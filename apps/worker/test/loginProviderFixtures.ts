import type { LoginProvider } from "@tetraboard/context-account";
import { legalVersion } from "@tetraboard/protocol/privacy";
import { env } from "cloudflare:workers";
import { expect, vi } from "vitest";
import {
  createOAuthStage,
  loginProviderLinkLifetimeMs,
  oauthLinkSecret,
} from "../src/adapters/account/loginProviderOAuth";
import { oauthDatabaseNow } from "../src/adapters/account/providerAuthorizationClock";
import { digest } from "../src/crypto";
import worker from "../src/worker";
import type { AdminEnv } from "../src/admin/auth";
import { accountFixture } from "./accountFixtures";

export const providerPath = "/api/account/login-providers";
export const ownSessionPath = "/api/account/session";

export function authRequest(path: string, init?: RequestInit, bindings: AdminEnv = env) {
  return worker.fetch(
    new Request(bindings.APP_ORIGIN + path, { redirect: "manual", ...init }),
    bindings,
    { waitUntil() {} } as unknown as ExecutionContext,
  );
}

export function authPost(
  path: string,
  value: unknown,
  cookie = "",
  bindings: AdminEnv = env,
  requestOrigin = bindings.APP_ORIGIN as string,
) {
  return authRequest(
    path,
    {
      method: "POST",
      headers: {
        Origin: requestOrigin,
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-Legal-Consent": legalVersion,
      },
      body: JSON.stringify(value),
    },
    bindings,
  );
}

async function expectedProfileId(cookie: string, bindings?: AdminEnv) {
  const registered = cookie.split(/;\s*/).find((pair) => pair.includes(".session_token="));
  if (!registered) return null;
  const response = await authRequest(ownSessionPath, { headers: { Cookie: registered } }, bindings);
  const body = await response.json<{ user?: { profileId?: string } | null }>();
  return body.user?.profileId ?? null;
}

export async function listProviders(cookie: string, bindings?: AdminEnv) {
  const profileId = await expectedProfileId(cookie, bindings);
  return authRequest(
    providerPath,
    { headers: { Cookie: cookie, "X-Account-Profile-Id": profileId ?? "none" } },
    bindings,
  );
}

export async function linkPost(
  input: Record<string, unknown>,
  cookie: string,
  bindings?: AdminEnv,
  origin?: string,
) {
  const profileId = await expectedProfileId(cookie, bindings);
  return authPost(`${providerPath}/link`, { ...input, profileId }, cookie, bindings, origin);
}

export function createOAuthProfile(
  provider: LoginProvider,
  email = `${crypto.randomUUID()}@example.test`,
) {
  return {
    provider,
    subject:
      provider === "google"
        ? `subject-${crypto.randomUUID()}`
        : BigInt(`0x${crypto.randomUUID().replaceAll("-", "").slice(0, 15)}`).toString(),
    email,
    token: `private-token-${crypto.randomUUID()}`,
  };
}

export type OAuthProfile = Omit<ReturnType<typeof createOAuthProfile>, "email"> & {
  email: string | null;
  verified?: boolean;
  claims?: Record<string, unknown>;
};

export async function registeredFixture(provider: LoginProvider, completed = true) {
  const account = await accountFixture(completed);
  const profile = createOAuthProfile(provider, `${account.id}@example.test`);
  // 旧移行アカウントと同じく、外部識別子は保持し解除トークンは持たない行です。
  await env.APP_DB.prepare(`INSERT INTO account(id,accountId,providerId,userId,createdAt,updatedAt)
    VALUES(?,?,?,?,?,?)`)
    .bind(
      crypto.randomUUID(),
      profile.subject,
      provider,
      account.id,
      new Date().toISOString(),
      new Date().toISOString(),
    )
    .run();
  return { ...account, profile };
}

export type OAuthFlow = {
  url: URL;
  session: string;
  binding: string;
};

export function cookiePair(response: Response, name: string) {
  return (
    response.headers
      .getSetCookie()
      .find((c) => c.split("=")[0]?.includes(name))
      ?.split(";")[0] ?? ""
  );
}

export function callbackCookie(flow: OAuthFlow) {
  return [flow.session, flow.binding].filter(Boolean).join("; ");
}

export async function beginLink(provider: LoginProvider, session: string, bindings?: AdminEnv) {
  const response = await linkPost({ provider }, session, bindings);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(issuedSession(response)).toBe("");
  const data = await response.json<{ status: string; url: string; attemptId: string }>();
  expect(data.status).toBe("redirect");
  expect(data.attemptId).toMatch(/^[0-9a-f-]{36}$/);
  return {
    url: new URL(data.url),
    session,
    binding: cookiePair(response, ".provider-link."),
    attemptId: data.attemptId,
  };
}

export async function beginLegacyLink(
  user: Awaited<ReturnType<typeof registeredFixture>>,
  target: LoginProvider,
) {
  const { url, write } = await createOAuthStage(env, user.profile.provider);
  const attemptId = crypto.randomUUID();
  const secret = oauthLinkSecret();
  const prefix = new URL(env.APP_ORIGIN).protocol === "https:" ? "__Host-" : "";
  const result = await env.APP_DB.prepare(`INSERT INTO login_provider_links(
    id,user_id,session_id,source_id,source_provider,source_subject,target_provider,stage,
    started_at_ms,expires_at_ms,binding_hash,state_hash,code_verifier,nonce)
    SELECT ?1,a.userId,s.id,a.id,a.providerId,a.accountId,?2,'source',
      ${oauthDatabaseNow},${oauthDatabaseNow}+${loginProviderLinkLifetimeMs},?3,?4,?5,?6
    FROM account a JOIN session s ON s.userId=a.userId
    WHERE a.userId=?7 AND a.addedLoginProvider=0 AND s.token=?8`)
    .bind(
      attemptId,
      target,
      await digest(secret),
      write.stateHash,
      write.codeVerifier,
      write.nonce,
      user.id,
      user.token,
    )
    .run();
  expect(result.meta.changes).toBe(1);
  return {
    url,
    session: user.cookie,
    binding: `${prefix}tetraboard-2026.provider-link.${attemptId}=${secret}`,
    attemptId,
  };
}

export function readNextLink<T extends OAuthFlow>(response: Response, flow: T) {
  expect(response.status).toBe(303);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(issuedSession(response)).toBe("");
  const binding = cookiePair(response, ".provider-link.");
  expect(binding).not.toEqual(flow.binding);
  return { ...flow, url: new URL(response.headers.get("Location")!), binding };
}

export async function beginNormal(
  provider: LoginProvider,
  destination?: "admin",
  bindings?: AdminEnv,
  cookie = "",
) {
  const response = await authPost(
    "/api/auth/sign-in/social",
    { provider, destination },
    cookie,
    bindings,
  );
  expect(response.status).toBe(200);
  const data = await response.json<{ url: string }>();
  return {
    url: new URL(data.url),
    session: cookie,
    binding: response.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
  };
}

export function oauthReturn(flow: OAuthFlow, query: Record<string, string>, bindings?: AdminEnv) {
  const redirectURI = new URL(flow.url.searchParams.get("redirect_uri")!);
  const params = new URLSearchParams({ state: flow.url.searchParams.get("state")!, ...query });
  return authRequest(
    `${redirectURI.pathname}?${params}`,
    { headers: { Cookie: callbackCookie(flow) } },
    bindings,
  );
}

export function issuedSession(response: Response) {
  return cookiePair(response, ".session_token");
}

export function expectLinkResult(
  response: Response,
  result: string,
  flow?: { attemptId: string } | null,
) {
  expect(response.status).toBe(303);
  const location = new URL(response.headers.get("Location")!, env.APP_ORIGIN);
  const attempt = location.searchParams.get("linkAttempt");
  expect(location.pathname).toBe("/account");
  expect(location.searchParams.getAll("linkResult")).toEqual([result]);
  expect(location.searchParams.size).toBe(attempt ? 2 : 1);
  if (flow !== undefined) expect(attempt).toBe(flow?.attemptId ?? null);
  else if (attempt) expect(attempt).toMatch(/^[0-9a-f-]{36}$/);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(issuedSession(response)).toBe("");
}

function base64url(value: Uint8Array | string) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return btoa(String.fromCharCode(...bytes))
    .replace(/=+$/, "")
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}

export async function mockProviderHTTP() {
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = {
    ...(await crypto.subtle.exportKey("jwk", pair.publicKey)),
    kid: "tb264",
    alg: "RS256",
  };
  const pending = new Map<
    string,
    { flow: OAuthFlow; profile: OAuthProfile; wait?: () => Promise<void> }
  >();
  const revoked: { provider: LoginProvider; token: string }[] = [];
  const failedRevocations = new Set<LoginProvider>();
  const rateLimitedRevocations = new Set<LoginProvider>();
  const beforeRevocations = new Map<
    LoginProvider,
    (signal: AbortSignal | undefined) => Promise<void>
  >();
  const beforeProviderChecks = new Map<LoginProvider, () => void>();
  const lostRevocationResponses = new Set<LoginProvider>();
  const invalidRevocations = new Set<LoginProvider>();
  const invalidAccessTokens = new Set<string>();
  const accessResponses = new Map<string, { subject?: string; status?: number }>();

  async function googleJWT(profile: OAuthProfile, url: URL) {
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      sub: profile.subject,
      email: profile.email,
      email_verified: profile.verified ?? true,
      name: "Private OAuth name",
      iss: "https://accounts.google.com",
      aud: env.GOOGLE_CLIENT_ID,
      iat: now,
      exp: now + 300,
      nonce: url.searchParams.get("nonce") ?? undefined,
      ...profile.claims,
    };
    const content = `${base64url(JSON.stringify({ alg: "RS256", kid: jwk.kid }))}.${base64url(JSON.stringify(payload))}`;
    const signature = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      pair.privateKey,
      new TextEncoder().encode(content),
    );
    return `${content}.${base64url(new Uint8Array(signature))}`;
  }

  async function tokenResponse(request: Request, provider: LoginProvider) {
    const params = new URLSearchParams(
      await request
        .formData()
        .then((form) => [...form].map(([key, value]) => [key, String(value)])),
    );
    const code = params.get("code")!;
    const item = pending.get(code);
    if (
      !item ||
      item.profile.provider !== provider ||
      params.get("redirect_uri") !== item.flow.url.searchParams.get("redirect_uri")
    )
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    const challenge = item.flow.url.searchParams.get("code_challenge");
    if (challenge) {
      const verifier = params.get("code_verifier") ?? "";
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
      if (base64url(new Uint8Array(hash)) !== challenge)
        return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    if (item.wait) await item.wait();
    return Response.json({
      access_token: code,
      refresh_token: "discarded-refresh",
      expires_in: 3600,
      token_type: "Bearer",
      scope: provider === "google" ? "openid email profile" : "identify email",
      ...(provider === "google" ? { id_token: await googleJWT(item.profile, item.flow.url) } : {}),
    });
  }

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const provider = url.hostname === "discord.com" ? "discord" : "google";
    if (url.pathname.endsWith("/revoke")) {
      revoked.push({
        provider,
        token: new URLSearchParams(
          await request
            .formData()
            .then((form) => [...form].map(([key, value]) => [key, String(value)])),
        ).get("token")!,
      });
      await beforeRevocations.get(provider)?.(init?.signal ?? undefined);
      if (lostRevocationResponses.has(provider))
        throw new Error("Simulated loss of revoke response");
      if (invalidRevocations.has(provider))
        return Response.json({ error: "invalid_token" }, { status: 400 });
      if (rateLimitedRevocations.has(provider)) return new Response(null, { status: 429 });
      return new Response(null, { status: failedRevocations.has(provider) ? 503 : 200 });
    }
    if (url.pathname.endsWith("/token")) return tokenResponse(request, provider);
    if (url.pathname.endsWith("/certs")) return Response.json({ keys: [jwk] });
    if (
      decodeURIComponent(url.pathname).endsWith("/users/@me") ||
      url.hostname === "openidconnect.googleapis.com"
    ) {
      beforeProviderChecks.get(provider)?.();
      const code = request.headers.get("authorization")?.split(" ")[1] ?? "";
      const profile = invalidAccessTokens.has(code) ? null : pending.get(code)?.profile;
      if (!profile) return Response.json({ error: "invalid_token" }, { status: 401 });
      const override = accessResponses.get(profile.token);
      if (override?.status) return new Response(null, { status: override.status });
      return Response.json({
        id: override?.subject ?? profile.subject,
        sub: override?.subject ?? profile.subject,
        email: profile.email,
        verified: profile.verified ?? true,
        avatar: null,
        username: "External Discord identity",
        discriminator: "0",
      });
    }
    throw new Error("Unexpected outbound request");
  });
  return {
    revoked,
    failedRevocations,
    rateLimitedRevocations,
    invalidRevocations,
    lostRevocationResponses,
    beforeRevocations,
    beforeProviderChecks,
    invalidAccessTokens,
    accessResponses,
    callback(
      flow: OAuthFlow,
      profile: OAuthProfile,
      options?: { wait?: () => Promise<void>; bindings?: AdminEnv },
    ) {
      // 同じ資格のテストでも各認可コードは別にします。
      const code = `${profile.token}-${crypto.randomUUID()}`;
      pending.set(code, { flow, profile, wait: options?.wait });
      return oauthReturn(flow, { code }, options?.bindings);
    },
  };
}

export async function credentialOwner(profile: OAuthProfile) {
  return env.APP_DB.prepare("SELECT userId FROM account WHERE providerId=? AND accountId=?")
    .bind(profile.provider, profile.subject)
    .first<string>("userId");
}

export async function rowCount(
  table:
    | "user"
    | "session"
    | "account"
    | "legal_consents"
    | "guest_oauth_flows"
    | "login_provider_links",
) {
  return env.APP_DB.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first<number>("count");
}

export function gateBatch(db: D1Database, statementPrefix: string) {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const matchingStatements = new WeakSet<D1PreparedStatement>();
  const database = new Proxy(db, {
    get(target, key) {
      if (key === "prepare")
        return (sql: string) => {
          const stmt = target.prepare(sql);
          if (!sql.startsWith(statementPrefix)) return stmt;
          return new Proxy(stmt, {
            get(statement, prop) {
              if (prop === "bind")
                return (...values: unknown[]) => {
                  const bound = statement.bind(...values);
                  matchingStatements.add(bound);
                  return bound;
                };
              return Reflect.get(statement, prop, statement);
            },
          });
        };
      if (key === "batch")
        return async (statements: D1PreparedStatement[]) => {
          if (statements.some((stmt) => matchingStatements.has(stmt))) {
            entered.resolve();
            await release.promise;
          }
          return target.batch(statements);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { database, entered: entered.promise, release: release.resolve };
}
