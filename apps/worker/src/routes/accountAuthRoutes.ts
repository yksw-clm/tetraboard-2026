import { isCurrentLegalVersion } from "@tetraboard/context-privacy";
import {
  recordRegistrationOAuthStart,
  writeRegistrationCompletionUsage,
  parseRegistrationAnalytics,
} from "../usageEvents/registration";
import type { RegistrationAnalyticsInput } from "@tetraboard/protocol";
import { prepareGuestLink, rememberGuestLink } from "../flows/guestRegistration/guestLink";
import { completeGuestLink } from "./guestLinkOAuth";
import { GuestLinkError, isLoginProvider, type LoginProvider } from "@tetraboard/context-account";
import { clearGuestSession } from "../routes/guestSession";
import { D1LegalConsent } from "../adapters/privacy/consent";
import { completeLegalAuthentication } from "../adapters/privacy/oauthConsent";
import { completeReauthentication } from "../adapters/privacy/deletionAuthentication";
import { legalVersion } from "@tetraboard/protocol/privacy";
import {
  completeRegistrationOAuth,
  prepareRegistrationOAuth,
  rememberRegistrationOAuth,
  type RegistrationFlow,
} from "../flows/guestRegistration/account";
import { Hono, type Context } from "hono";
import { APIError } from "better-auth/api";
import {
  canUpdateOAuthAccount,
  useAtomicOAuthRegistration,
} from "../adapters/account/oauthRegistration";
import { leaveQueuesForSignOut } from "../flows/accountSignOut";
import { recordOAuthLastLogin } from "./recordOAuthLastLogin";
import { logOAuthCallbackFailure } from "./oauthCallbackFailure";
import {
  accountIdentity,
  createAuth,
  socialProviderConfigured,
  type AuthEnv,
  type OAuthCallback,
  type StoredProfile,
} from "../adapters/account/auth";

type AuthRouteEnv = { Bindings: AuthEnv };
type SocialSignIn = {
  provider: LoginProvider;
  adminLogin: boolean;
  analytics: RegistrationAnalyticsInput | undefined;
  registration: RegistrationFlow | undefined;
  guest: StoredProfile | null;
};

export const accountAuthRoutes = new Hono<AuthRouteEnv>();
const error = (message: string) => ({ message });
const providerNames: Record<LoginProvider, string> = {
  google: "Google",
  discord: "Discord",
  twitter: "X",
};
const callbackPath = "/auth/callback/";

async function handleOAuthCallback(c: Context<AuthRouteEnv>, path: string) {
  const callback: OAuthCallback = { createdAccounts: new Set() };
  const auth = createAuth(c.env, callback);
  const context = await auth.$context;
  useAtomicOAuthRegistration(context.adapter, c.env, context.generateId);
  const updateAccount = context.internalAdapter.updateAccount.bind(context.internalAdapter);
  context.internalAdapter.updateAccount = async (id, account) => {
    if (!(await canUpdateOAuthAccount(c.env, id)))
      throw new APIError("CONFLICT", { code: "unable_to_update_account" });
    return updateAccount(id, account);
  };
  const response = await auth.handler(
    new Request(`${c.env.APP_ORIGIN}/api${path}${new URL(c.req.url).search}`, c.req.raw),
  );
  await completeGuestLink(c.req.raw, response, c.env);
  await completeReauthentication(c.req.raw, response, c.env);
  await completeLegalAuthentication(c.req.raw, response, c.env);
  await completeRegistrationOAuth(c.req.raw, response, c.env);
  await writeRegistrationCompletionUsage(
    c.env,
    c.req.raw,
    response,
    callback.createdAccounts.size > 0,
  );
  await recordOAuthLastLogin(c.req.raw, response, c.env, callback.issuedSession);
  logOAuthCallbackFailure(c.req.raw, response, c.env, path.slice(callbackPath.length));
  return response;
}

async function prepareSocialSignIn(c: Context<AuthRouteEnv>): Promise<SocialSignIn | Response> {
  let input: unknown;
  try {
    const body = await c.req.text();
    input = body ? JSON.parse(body) : {};
  } catch {
    return c.json(error("認証方法の指定が正しくありません。"), 400);
  }
  if (!input || typeof input !== "object" || Array.isArray(input))
    return c.json(error("認証方法の指定が正しくありません。"), 400);
  const data = input as Record<string, unknown>;
  const provider = data.provider === undefined ? "google" : data.provider;
  if (!isLoginProvider(provider)) return c.json(error("認証方法の指定が正しくありません。"), 400);
  if (
    data.destination !== "admin" &&
    !isCurrentLegalVersion(data.consentVersion, legalVersion) &&
    !isCurrentLegalVersion(c.req.header("X-Legal-Consent"), legalVersion)
  )
    return c.json(error("規約と年齢条件を確認してください。"), 403);
  const adminLogin = data.destination === "admin";
  const analytics = parseRegistrationAnalytics(data.analytics);
  let registration: RegistrationFlow | undefined;
  if (data.registration !== undefined) {
    if (adminLogin) return c.json(error("管理画面のログインでは対局を引き継げません。"), 400);
    registration = await prepareRegistrationOAuth(c.env, data.registration);
  }
  const guest = adminLogin ? null : await prepareGuestLink(c.req.raw, c.env, registration);
  if (registration?.guest_account_id && !guest)
    throw new GuestLinkError("連携を始めたゲスト本人でお試しください。");
  if (adminLogin && provider !== "google")
    return c.json(error("管理画面にはGoogleでログインしてください。"), 400);
  if (!socialProviderConfigured(c.env, provider))
    return c.json(error(`${providerNames[provider]}ログインは準備中です。`), 503);
  return { provider, adminLogin, analytics, registration, guest };
}

async function rememberSocialSignIn(
  c: Context<AuthRouteEnv>,
  response: Response,
  { provider, analytics, registration, guest }: SocialSignIn,
) {
  const data = (await response.clone().json()) as { url?: string };
  const state = data.url ? new URL(data.url).searchParams.get("state") : null;
  if (!state) return;
  await new D1LegalConsent(c.env.APP_DB).rememberOAuthConsent(state, provider, legalVersion);
  if (registration) await rememberRegistrationOAuth(c.env, registration, state, provider);
  if (guest)
    await rememberGuestLink(
      c.req.raw,
      c.env,
      guest,
      state,
      provider,
      registration?.guest_account_id ? registration.id : undefined,
    );
  await recordRegistrationOAuthStart(c.req.raw, c.env, analytics);
}

function postToAuth(c: Context<AuthRouteEnv>, path: string, body: object) {
  return createAuth(c.env).handler(
    new Request(`${c.env.APP_ORIGIN}/api${path}`, {
      method: "POST",
      headers: c.req.raw.headers,
      body: JSON.stringify(body),
    }),
  );
}

async function handleSocialSignIn(c: Context<AuthRouteEnv>, path: string) {
  const signIn = await prepareSocialSignIn(c);
  if (signIn instanceof Response) return signIn;
  const { provider, adminLogin } = signIn;
  // 許可したプロバイダーだけを使い、遷移先はサーバーで固定します。
  const response = await postToAuth(c, path, {
    provider,
    callbackURL: adminLogin ? "/admin" : "/account",
    newUserCallbackURL: adminLogin ? "/admin" : "/account/setup",
    errorCallbackURL: adminLogin ? "/login?destination=admin" : "/login",
  });
  if (!adminLogin && response.ok) await rememberSocialSignIn(c, response, signIn);
  return response;
}

async function handleSignOut(c: Context<AuthRouteEnv>, path: string) {
  const user = await accountIdentity(c.req.raw, c.env);
  if (user?.isAnonymous) return c.json(error("ゲストはログアウトできません。"), 403);
  if (user) await leaveQueuesForSignOut(c.env, user.id);
  const response = await postToAuth(c, path, {});
  if (response.ok) await clearGuestSession(c.req.raw, c.env);
  return response;
}

accountAuthRoutes.on(["GET", "POST"], "/auth/*", async (c) => {
  const path = new URL(c.req.url).pathname.replace(/^\/api/, "");
  if (c.req.method === "GET" && path.startsWith(callbackPath)) {
    const provider = path.slice(callbackPath.length);
    if (
      isLoginProvider(provider) &&
      (provider !== "twitter" || socialProviderConfigured(c.env, provider))
    )
      return handleOAuthCallback(c, path);
  }
  if (c.req.method !== "POST" || !["/auth/sign-in/social", "/auth/sign-out"].includes(path))
    return c.json(error("見つかりません。"), 404);
  if (c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json(error("操作元を確認できません。ページを開き直してください。"), 403);
  return path === "/auth/sign-out" ? handleSignOut(c, path) : handleSocialSignIn(c, path);
});
