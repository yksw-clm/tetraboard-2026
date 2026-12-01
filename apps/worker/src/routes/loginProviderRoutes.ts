import {
  isLoginProvider,
  matchesLoginProvider,
  type LoginProvider,
  type LoginProviderLinkResult,
} from "@tetraboard/context-account";
import { Hono, type Context } from "hono";
import { accountSessionIdentity, type AuthEnv } from "../adapters/account/auth";
import { D1LoginProviderLinks, type LinkFlow } from "../adapters/account/loginProviderLinks";
import {
  createOAuthStage,
  loginProviderLinkLifetimeMs,
  oauthLinkConfigured,
  oauthLinkSecret,
  sealLoginCredential,
  verifyLoginCredential,
} from "../adapters/account/loginProviderOAuth";
import { digest } from "../crypto";

type RouteEnv = { Bindings: AuthEnv };
type RouteContext = Context<RouteEnv>;
export const loginProviderRoutes = new Hono<RouteEnv>();
const path = "/account/login-providers";
const secretPattern = /^[a-f0-9]{64}$/;

loginProviderRoutes.use(`${path}/*`, async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  await next();
});
loginProviderRoutes.onError((_err, c) =>
  c.json({ message: "ログイン方法を確認できませんでした。" }, 503),
);

async function requireLinkIdentity(c: RouteContext, store: D1LoginProviderLinks) {
  const session = await accountSessionIdentity(c.req.raw, c.env, { refresh: false });
  if (!session) return c.json({ message: "ログインしてください。" }, 401);
  const identity = { userId: session.user.id, sessionId: session.sessionId };
  const blocker = await store.readBlocker(identity, Date.now());
  if (blocker === "unauthorized") return c.json({ message: "ログインしてください。" }, 401);
  if (blocker) return c.json({ code: blocker }, 409);
  return identity;
}

function readProvider(input: unknown) {
  if (!input || typeof input !== "object" || Object.keys(input).length !== 1) return null;
  if ("provider" in input && isLoginProvider(input.provider)) return input.provider;
  return null;
}

function cookieName(env: AuthEnv, id: string) {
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

function returnResult(c: RouteContext, result: LoginProviderLinkResult) {
  return c.redirect(`/account?linkResult=${result}`, 303);
}

loginProviderRoutes.get(path, async (c) => {
  const store = new D1LoginProviderLinks(c.env.APP_DB);
  const identity = await requireLinkIdentity(c, store);
  if (identity instanceof Response) return identity;
  const { providers } = await store.readProviders(identity.userId);
  return c.json({ providers });
});

loginProviderRoutes.post(`${path}/link`, async (c) => {
  if (c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json({ message: "操作元を確認できません。" }, 403);
  const store = new D1LoginProviderLinks(c.env.APP_DB);
  const identity = await requireLinkIdentity(c, store);
  if (identity instanceof Response) return identity;
  const provider = readProvider(await c.req.json().catch(() => null));
  if (!provider) return c.json({ message: "認証方法の指定が正しくありません。" }, 400);

  const { providers, source } = await store.readProviders(identity.userId);
  if (providers.includes(provider)) return c.json({ status: "already_linked" });
  if (
    !source ||
    !oauthLinkConfigured(c.env, source.providerId) ||
    !oauthLinkConfigured(c.env, provider)
  )
    return c.json({ message: "ログイン方法を追加できません。" }, 503);

  const now = Date.now();
  if (!(await store.allowStart(identity.userId, now, loginProviderLinkLifetimeMs)))
    return c.json({ message: "時間をおいてもう一度お試しください。" }, 503);
  const { url, write } = await createOAuthStage(c.env, source.providerId);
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
      expiresAt: now + loginProviderLinkLifetimeMs,
    },
    Date.now(),
  );
  if (!started) {
    const current = await requireLinkIdentity(c, store);
    if (current instanceof Response) return current;
    if ((await store.readProviders(current.userId)).providers.includes(provider))
      return c.json({ status: "already_linked" });
    return c.json({ message: "ログイン方法を追加できません。" }, 503);
  }

  setBinding(c, id, binding, loginProviderLinkLifetimeMs / 1000);
  return c.json({ status: "redirect", url: url.href });
});

loginProviderRoutes.get(`${path}/callback/:provider`, async (c) => {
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
    !state ||
    !secretPattern.test(state) ||
    params.getAll("state").length !== 1
  )
    return returnResult(c, "restart");
  const session = await accountSessionIdentity(c.req.raw, c.env, { refresh: false });
  if (!session) return returnResult(c, "restart");
  const store = new D1LoginProviderLinks(c.env.APP_DB);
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

  try {
    return await completeClaimedStage(
      c,
      store,
      { ...flow, code_verifier: flow.code_verifier },
      provider,
      params,
    );
  } finally {
    // 次の認可へ進んだ行は保持し、交換済みの段階だけを回収します。
    await store.discardClaimed(flow);
  }
}

async function completeClaimedStage(
  c: RouteContext,
  store: D1LoginProviderLinks,
  flow: LinkFlow & { code_verifier: string },
  provider: LoginProvider,
  params: URLSearchParams,
) {
  setBinding(c, flow.id, "", 0);
  if (params.has("error"))
    return returnResult(c, params.get("error") === "access_denied" ? "cancelled" : "unavailable");
  const code = params.get("code");
  const issuer = params.get("iss");
  const expectedIssuer =
    provider === "google" ? "https://accounts.google.com" : "https://discord.com";
  if (
    !code ||
    params.getAll("code").length !== 1 ||
    params.getAll("iss").length > 1 ||
    (issuer !== null && issuer !== expectedIssuer)
  )
    return returnResult(c, "restart");
  const credential = await verifyLoginCredential(
    c.env,
    provider,
    code,
    flow.code_verifier,
    flow.nonce,
  );
  if (!credential) return returnResult(c, "unavailable");
  if (flow.stage === "target") {
    if (!credential.verifiedEmail) return returnResult(c, "unavailable");
    return returnResult(
      c,
      await store.finish(flow, await sealLoginCredential(c.env, credential), Date.now()),
    );
  }
  if (
    !matchesLoginProvider(
      { provider: flow.source_provider, subject: flow.source_subject },
      credential,
    )
  )
    return returnResult(c, "restart");

  const binding = oauthLinkSecret();
  const next = await createOAuthStage(c.env, flow.target_provider);
  const advanced = await store.advance(
    flow,
    { ...next.write, bindingHash: await digest(binding) },
    Date.now(),
  );
  if (!advanced) return returnResult(c, "restart");
  c.header("Set-Cookie", undefined);
  setBinding(c, flow.id, binding, Math.ceil((flow.expires_at_ms - Date.now()) / 1000));
  return c.redirect(next.url.href, 303);
}
