import { providerAccessSubject } from "../adapters/account/providerAccessIdentity";
import {
  isLoginProvider,
  matchesLoginProvider,
  type LoginProvider,
  type LoginProviderLinkResult,
} from "@tetraboard/context-account";
import { Hono, type Context } from "hono";
import { accountSessionIdentity, socialProviderConfigured } from "../adapters/account/auth";
import { D1LoginProviderLinks, type LinkFlow } from "../adapters/account/loginProviderLinks";
import {
  callbackAuthorizationCode,
  createOAuthStage,
  loginProviderLinkLifetimeMs,
  oauthLinkSecret,
  sealLoginCredential,
  verifyLoginCredential,
} from "../adapters/account/loginProviderOAuth";
import { providerDeletionHash } from "../adapters/account/providerDeletionHold";
import { adminAccountIds, type AdminEnv } from "../admin/auth";
import { digest } from "../crypto";
import {
  handleDeletionProviderCallback,
  isDeletionProviderState,
} from "./deletionProviderAuthorization";

type RouteEnv = { Bindings: AdminEnv };
type RouteContext = Context<RouteEnv>;
export const loginProviderRoutes = new Hono<RouteEnv>();
const path = "/account/login-providers";
const secretPattern = /^[a-f0-9]{64}$/;
const profileHeader = "X-Account-Profile-Id";

loginProviderRoutes.use(`${path}/*`, async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  await next();
});
loginProviderRoutes.onError((_err, c) =>
  c.json({ message: "ログイン方法を確認できませんでした。" }, 503),
);

async function requireLinkIdentity(
  c: RouteContext,
  store: D1LoginProviderLinks,
  expected: unknown,
) {
  const session = await accountSessionIdentity(c.req.raw, c.env, { refresh: false });
  const unauthorized = () => c.json({ message: "ログイン状態を確認してください。" }, 401);
  if (!session) return unauthorized();
  const profileId = session.user.publicProfileId ?? null;
  if (expected !== undefined && expected !== profileId) return unauthorized();
  const identity = { userId: session.user.id, sessionId: session.sessionId, profileId };
  const blocker = await store.readBlocker(identity, Date.now());
  if (blocker === "unauthorized") return unauthorized();
  if (blocker)
    return c.json({ code: blocker, ...(expected === undefined ? {} : { profileId }) }, 409);
  // 公開IDがない本人や旧クライアントは、手続き前の確認までに制限します。
  if (!profileId || expected === undefined) return unauthorized();
  return identity;
}

function expectedProfileId(input: unknown) {
  return input && typeof input === "object" && "profileId" in input ? input.profileId : undefined;
}

function readProvider(input: unknown) {
  if (!input || typeof input !== "object" || Object.keys(input).length !== 2) return null;
  if ("provider" in input && isLoginProvider(input.provider)) return input.provider;
  return null;
}

function cookieName(env: AdminEnv, id: string) {
  const secure = new URL(env.APP_ORIGIN).protocol === "https:";
  return `${secure ? "__Host-" : ""}tetraboard-2026.provider-link.${id}`;
}

function setBinding(c: RouteContext, id: string, binding: string, maxAge: number) {
  const secure = new URL(c.env.APP_ORIGIN).protocol === "https:";
  c.header(
    "Set-Cookie",
    `${cookieName(c.env, id)}=${binding}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`,
    { append: true },
  );
}

async function readBinding(c: RouteContext, id: string) {
  const name = cookieName(c.env, id) + "=";
  const cookie = c.req
    .header("Cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(name))
    ?.slice(name.length);
  return cookie && secretPattern.test(cookie) ? digest(cookie) : null;
}

function returnResult(c: RouteContext, result: LoginProviderLinkResult, flow?: LinkFlow) {
  const params = new URLSearchParams({ linkResult: result });
  if (flow && flow.expires_at_ms > Date.now()) params.set("linkAttempt", flow.id);
  return c.redirect(`/account?${params}`, 303);
}

loginProviderRoutes.get(path, async (c) => {
  const store = new D1LoginProviderLinks(c.env.APP_DB, c.env.OAUTH_WRITE_DB_ID);
  const expected = c.req.header(profileHeader);
  const identity = await requireLinkIdentity(c, store, expected === "none" ? null : expected);
  if (identity instanceof Response) return identity;
  const { providers } = await store.readProviders(identity.userId);
  return c.json({ providers, profileId: identity.profileId });
});

loginProviderRoutes.post(`${path}/link`, async (c) => {
  if (c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json({ message: "操作元を確認できません。" }, 403);
  const store = new D1LoginProviderLinks(c.env.APP_DB, c.env.OAUTH_WRITE_DB_ID);
  const input: unknown = await c.req.json().catch(() => null);
  const expected = expectedProfileId(input);
  const identity = await requireLinkIdentity(c, store, expected);
  if (identity instanceof Response) return identity;
  const provider = readProvider(input);
  if (!provider) return c.json({ message: "認証方法の指定が正しくありません。" }, 400);

  if (c.env.LOGIN_PROVIDER_LINKING_ENABLED === "false")
    return c.json({ message: "ログイン方法を追加できません。" }, 503);

  const targetConfigured = socialProviderConfigured(c.env, provider);
  if (provider === "twitter" && !targetConfigured)
    return c.json({ message: "Xログインは準備中です。" }, 503);

  const { providers, source } = await store.readProviders(identity.userId);
  if (providers.includes(provider)) return c.json({ status: "already_linked" });
  if (!source || !socialProviderConfigured(c.env, source.providerId) || !targetConfigured)
    return c.json({ message: "ログイン方法を追加できません。" }, 503);

  const now = Date.now();
  if (!(await store.allowStart(identity.userId, now, loginProviderLinkLifetimeMs)))
    return c.json({ message: "時間をおいてもう一度お試しください。" }, 503);
  const stage =
    provider === "google" && adminAccountIds(c.env)?.includes(identity.userId)
      ? "source"
      : "target";
  const { url, write } = await createOAuthStage(
    c.env,
    stage === "source" ? source.providerId : provider,
  );
  const binding = oauthLinkSecret();
  const id = crypto.randomUUID();
  const started = await store.start(
    identity,
    source,
    provider,
    {
      ...write,
      id,
      bindingHash: await digest(binding),
      stage,
    },
    Date.now(),
  );
  if (!started) {
    const current = await requireLinkIdentity(c, store, expected);
    if (current instanceof Response) return current;
    if ((await store.readProviders(current.userId)).providers.includes(provider))
      return c.json({ status: "already_linked" });
    return c.json({ message: "ログイン方法を追加できません。" }, 503);
  }

  setBinding(c, id, binding, loginProviderLinkLifetimeMs / 1000);
  return c.json({ status: "redirect", url: url.href, attemptId: id });
});

loginProviderRoutes.get(`${path}/callback/:provider`, async (c) => {
  const params = new URL(c.req.url).searchParams;
  if (isDeletionProviderState(params.get("state")))
    return handleDeletionProviderCallback(c, c.req.param("provider"), params);
  if (c.env.LOGIN_PROVIDER_LINKING_ENABLED === "false") return returnResult(c, "unavailable");
  try {
    return await handleLinkCallback(c, c.req.param("provider"));
  } catch {
    return returnResult(c, "unavailable");
  }
});

async function handleLinkCallback(c: RouteContext, provider: string) {
  const params = new URL(c.req.url).searchParams;
  const state = params.get("state");
  if (
    !isLoginProvider(provider) ||
    (provider === "twitter" && params.has("iss")) ||
    !state ||
    !secretPattern.test(state) ||
    params.getAll("state").length !== 1
  )
    return returnResult(c, "restart");
  const session = await accountSessionIdentity(c.req.raw, c.env, { refresh: false });
  if (!session) return returnResult(c, "restart");
  const store = new D1LoginProviderLinks(c.env.APP_DB, c.env.OAUTH_WRITE_DB_ID);
  const stateHash = await digest(state);
  const flow = await store.findStage(
    { userId: session.user.id, sessionId: session.sessionId },
    stateHash,
    Date.now(),
  );
  const expected = flow?.stage === "source" ? flow.source_provider : flow?.target_provider;
  if (
    !flow?.code_verifier ||
    provider !== expected ||
    flow.binding_hash !== (await readBinding(c, flow.id)) ||
    !(await store.claimStage(flow, stateHash, Date.now()))
  )
    return returnResult(c, "restart");

  const result = await completeClaimedStage(
    c,
    store,
    { ...flow, code_verifier: flow.code_verifier },
    provider,
    params,
  ).catch(() => "unavailable" as const);
  // 次の認可へ進んだ行と、確定batchで消費済みの行には回収処理が不要です。
  if (result instanceof Response) return result;
  try {
    await store.discardClaimed(flow);
  } catch {
    // 使用済みの state は既に失効しており、残った行は定期処理で期限後に回収します。
    console.warn("Login provider link cleanup will be retried");
  }
  return returnResult(c, result, flow);
}

async function completeClaimedStage(
  c: RouteContext,
  store: D1LoginProviderLinks,
  flow: LinkFlow & { code_verifier: string },
  provider: LoginProvider,
  params: URLSearchParams,
): Promise<Response | LoginProviderLinkResult> {
  setBinding(c, flow.id, "", 0);
  if (params.has("error"))
    return params.get("error") === "access_denied" ? "cancelled" : "unavailable";
  const code = callbackAuthorizationCode(params, provider);
  if (!code) return "restart";
  const credential = await verifyLoginCredential(
    c.env,
    provider,
    code,
    flow.code_verifier,
    flow.nonce,
  );
  if (!credential) return "unavailable";
  if (flow.stage === "target") {
    if (provider !== "twitter" && !credential.verifiedEmail) return "unavailable";
    // Discord と X はコード交換で得たアクセストークンで既に本人情報を取得しています。
    if (provider === "google" && !(await matchesGoogleAccessToken(credential))) return "restart";
    return returnResult(
      c,
      await store.finish(
        flow,
        {
          ...(await sealLoginCredential(c.env, credential)),
          subjectHash: await providerDeletionHash(c.env, provider, credential.subject),
        },
        Date.now(),
      ),
      flow,
    );
  }
  if (
    !matchesLoginProvider(
      { provider: flow.source_provider, subject: flow.source_subject },
      credential,
    )
  )
    return "restart";

  const binding = oauthLinkSecret();
  const next = await createOAuthStage(c.env, flow.target_provider);
  const advanced = await store.advance(
    flow,
    { ...next.write, bindingHash: await digest(binding) },
    Date.now(),
  );
  if (!advanced) return "restart";
  c.header("Set-Cookie", undefined);
  setBinding(c, flow.id, binding, Math.ceil((flow.expires_at_ms - Date.now()) / 1000));
  return c.redirect(next.url.href, 303);
}

async function matchesGoogleAccessToken(
  credential: NonNullable<Awaited<ReturnType<typeof verifyLoginCredential>>>,
) {
  const token = credential.tokens.accessToken;
  return token
    ? (await providerAccessSubject("google", token).catch(() => null)) === credential.subject
    : false;
}
