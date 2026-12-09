import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { responseCookies } from "../src/adapters/account/authCookies";
import { sealToken } from "../src/adapters/account/authTokens";
import { processDeletions } from "../src/flows/accountPurge/processDeletions";
import { guest } from "./guestAccountsFixtures";
import {
  authenticateDeletion,
  beginDeletionProviderReauth,
  deletionConfirmation,
  deletionState,
  expectDeletionProviderReturn,
  getQueuedRevocations,
  submitDeletion,
} from "./loginProviderDeletionFixtures";
import {
  authPost,
  authRequest,
  beginLink,
  beginNormal,
  callbackCookie,
  createOAuthProfile,
  expectLinkResult,
  issuedSession,
  linkPost,
  mockProviderHTTP,
  oauthReturn,
  ownSessionPath,
  registeredFixture,
} from "./loginProviderFixtures";

const signInPath = "/api/auth/sign-in/social";
const reauthPath = "/api/account/deletion/reauth";

function mockTwitterHTTP(fallback?: typeof fetch) {
  const bindings = { ...env, X_CLIENT_ID: "fixture-x", X_CLIENT_SECRET: crypto.randomUUID() };
  const { subject, token } = createOAuthProfile("twitter");
  const calls = { lookup: 0, exchange: 0, revoke: 0 };
  const outcome = { lookup: 200, revoke: 200 };
  const basic = `Basic ${btoa(`${bindings.X_CLIENT_ID}:${bindings.X_CLIENT_SECRET}`)}`;

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    if (request.url === "https://api.x.com/2/users/me") {
      calls.lookup++;
      expect(request.method).toBe("GET");
      expect(request.headers.get("Authorization") === `Bearer ${token}`).toBe(true);
      return Response.json(
        { data: { id: subject, name: "外部名", username: "external_handle" } },
        { status: outcome.lookup },
      );
    }
    if (request.url === "https://api.x.com/2/oauth2/token") {
      calls.exchange++;
      expect(request.method).toBe("POST");
      expect(request.headers.get("Authorization") === basic).toBe(true);
      expect((await request.formData()).get("code_verifier")).toBeTruthy();
      return Response.json({
        access_token: token,
        token_type: "Bearer",
        expires_in: 7200,
        scope: "tweet.read users.read",
      });
    }
    if (request.url === "https://api.x.com/2/oauth2/revoke") {
      calls.revoke++;
      expect(request.method).toBe("POST");
      expect(request.headers.get("Authorization") === basic).toBe(true);
      expect(request.headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
      const form = await request.formData();
      expect([...form.keys()]).toEqual(["token"]);
      expect(form.get("token") === token).toBe(true);
      return Response.json({ revoked: outcome.revoke === 200 }, { status: outcome.revoke });
    }
    if (fallback) return fallback(input, init);
    throw new Error("Unexpected X OAuth request");
  });
  return { bindings, subject, token, calls, outcome };
}

function expectTwitterAuthorization(url: URL, callback: string) {
  expect(url.origin + url.pathname).toBe("https://x.com/i/oauth2/authorize");
  expect(url.searchParams.get("redirect_uri")).toBe(`${env.APP_ORIGIN}${callback}`);
  expect(url.searchParams.get("scope")?.split(" ").sort()).toEqual(["tweet.read", "users.read"]);
  expect(url.searchParams.get("prompt")).toBeNull();
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("code_challenge")).toBeTruthy();
}

async function twitterRegistration(oauth: ReturnType<typeof mockTwitterHTTP>) {
  const flow = await beginNormal("twitter", undefined, oauth.bindings);
  expectTwitterAuthorization(flow.url, "/api/auth/callback/twitter");
  const response = await oauthReturn(flow, { code: "fixture-code" }, oauth.bindings);
  expect(new URL(response.headers.get("Location")!, env.APP_ORIGIN).pathname).toBe(
    "/account/setup",
  );
  const user =
    await env.APP_DB.prepare(`SELECT u.id,u.email,u.emailVerified,u.name,u.username,u.image,
    u.profileCompleted,a.last_login_at_ms FROM user u JOIN account a ON a.userId=u.id
    WHERE a.providerId='twitter' AND a.accountId=?`)
      .bind(oauth.subject)
      .first<{ id: string; last_login_at_ms: number }>();
  expect(user).toMatchObject({
    email: `${oauth.subject}@twitter.placeholder.invalid`,
    emailVerified: 0,
    name: "",
    username: null,
    image: null,
    profileCompleted: 0,
  });
  expect(user?.last_login_at_ms).toBeGreaterThan(0);
  const cookie = issuedSession(response);
  expect(cookie).toBeTruthy();
  return { id: user!.id, cookie };
}

afterEach(() => vi.restoreAllMocks());

test("X はメールなしの登録と再ログインそれぞれで users/me を 1 回だけ呼ぶ", async () => {
  const oauth = mockTwitterHTTP();
  const user = await twitterRegistration(oauth);
  expect(oauth.calls).toEqual({ exchange: 1, lookup: 1, revoke: 0 });
  const flow = await beginNormal("twitter", undefined, oauth.bindings);
  const response = await oauthReturn(flow, { code: "fixture-code" }, oauth.bindings);
  expect(new URL(response.headers.get("Location")!, env.APP_ORIGIN).pathname).toBe("/account");
  expect(oauth.calls).toEqual({ exchange: 2, lookup: 2, revoke: 0 });
  const sessions = await env.APP_DB.prepare("SELECT loginProvider FROM session WHERE userId=?")
    .bind(user.id)
    .all();
  expect(sessions.results).toEqual([{ loginProvider: "twitter" }, { loginProvider: "twitter" }]);
  await env.APP_DB.prepare("UPDATE session SET expiresAt=? WHERE userId=?")
    .bind(new Date(Date.now() + 5 * 86_400_000).toISOString(), user.id)
    .run();
  const session = await authRequest(
    ownSessionPath,
    { headers: { Cookie: issuedSession(response) } },
    oauth.bindings,
  );
  expect(await session.json()).toMatchObject({ user: { profileCompleted: false } });
  expect(issuedSession(session)).toBeTruthy();
  expect(oauth.calls.lookup).toBe(2);
});

test("ゲストが X で登録すると内部 ID と名前を保ったまま登録者になり、users/me は 1 回だけ呼ぶ", async () => {
  const oauth = mockTwitterHTTP();
  const anon = await guest();
  const flow = await beginNormal("twitter", undefined, oauth.bindings, anon.cookie);
  expectTwitterAuthorization(flow.url, "/api/auth/callback/twitter");
  const response = await oauthReturn(flow, { code: "fixture-code" }, oauth.bindings);
  expect(issuedSession(response)).toBeTruthy();
  const owner = await env.APP_DB.prepare(`SELECT u.id,u.name,u.email,u.emailVerified,u.isAnonymous
    FROM user u JOIN account a ON a.userId=u.id WHERE a.providerId='twitter' AND a.accountId=?`)
    .bind(oauth.subject)
    .first();
  expect(owner).toEqual({
    id: anon.id,
    name: anon.user.name,
    email: `${oauth.subject}@twitter.placeholder.invalid`,
    emailVerified: 0,
    isAnonymous: 0,
  });
  expect(oauth.calls).toEqual({ exchange: 1, lookup: 1, revoke: 0 });
});

test("X の本人情報の取得に失敗したらログインへ戻る", async () => {
  const oauth = mockTwitterHTTP();
  oauth.outcome.lookup = 503;
  const flow = await beginNormal("twitter", undefined, oauth.bindings);
  const response = await oauthReturn(flow, { code: "fixture-code" }, oauth.bindings);
  const location = new URL(response.headers.get("Location")!, env.APP_ORIGIN);
  expect(location.pathname).toBe("/login");
  expect(location.searchParams.getAll("error")).toEqual(["unable_to_get_user_info"]);
  expect(issuedSession(response)).toBe("");
  expect(oauth.calls).toEqual({ exchange: 1, lookup: 1, revoke: 0 });
});

test("X の開始は ID と secret がそろう環境に限り、管理画面と追加連携では拒否する", async () => {
  const oauth = mockTwitterHTTP();
  for (const missing of [{ X_CLIENT_ID: undefined }, { X_CLIENT_SECRET: undefined }]) {
    const response = await authPost(signInPath, { provider: "twitter" }, "", {
      ...oauth.bindings,
      ...missing,
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ message: "Xログインは準備中です。" });
  }
  const admin = await authPost(
    signInPath,
    { provider: "twitter", destination: "admin" },
    "",
    oauth.bindings,
  );
  expect(admin.status).toBe(400);
  const user = await registeredFixture("google");
  expect((await linkPost({ provider: "twitter" }, user.cookie, oauth.bindings)).status).toBe(400);
  expect(oauth.calls).toEqual({ exchange: 0, lookup: 0, revoke: 0 });
});

test("X で登録した本人を X で再認証し、取り消しが成功するまで退会を保留する", async () => {
  const oauth = mockTwitterHTTP();
  const user = await twitterRegistration(oauth);
  const response = await authPost(reauthPath, {}, user.cookie, oauth.bindings);
  expect(response.status).toBe(200);
  const flow = {
    url: new URL((await response.json<{ url: string }>()).url),
    session: user.cookie,
    binding: response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; "),
  };
  expectTwitterAuthorization(flow.url, "/api/auth/callback/twitter");
  const reauthenticated = await oauthReturn(flow, { code: "fixture-code" }, oauth.bindings);
  expect(new URL(reauthenticated.headers.get("Location")!, env.APP_ORIGIN).pathname).toBe(
    "/account/deletion",
  );
  const cookie = responseCookies(
    new Request(env.APP_ORIGIN, { headers: { Cookie: callbackCookie(flow) } }),
    reauthenticated,
  ).get("Cookie")!;
  oauth.outcome.revoke = 429;
  const result = await submitDeletion(cookie, env.APP_DB, oauth.bindings);
  expect(result.response.status).toBe(202);
  const { receipt } = await result.response.json<{ receipt: string }>();
  await result.cleanup;
  expect(await deletionState(receipt)).toEqual({ status: "processing" });
  expect(await getQueuedRevocations(user.id)).toEqual(["twitter"]);
  expect(oauth.calls).toEqual({ exchange: 2, lookup: 2, revoke: 1 });

  oauth.outcome.revoke = 200;
  await processDeletions(oauth.bindings, user.id);
  expect(await deletionState(receipt)).toEqual({ status: "complete" });
  expect(oauth.calls).toEqual({ exchange: 2, lookup: 2, revoke: 2 });
});

test("追加した X の資格が期限切れなら外部確認を省き、退会の再認可で更新する", async () => {
  const discord = await mockProviderHTTP();
  const user = await registeredFixture("discord");
  const google = createOAuthProfile("google");
  expectLinkResult(
    await discord.callback(await beginLink("google", user.cookie), google),
    "linked",
  );
  const cookie = await authenticateDeletion(discord, user.profile, user.cookie);
  const oauth = mockTwitterHTTP(vi.mocked(fetch).getMockImplementation());
  const expired = new Date(Date.now() - 1_000).toISOString();
  await env.APP_DB.prepare(`INSERT INTO account(id,accountId,providerId,userId,accessToken,
    accessTokenExpiresAt,addedLoginProvider,createdAt,updatedAt)
    VALUES(?,?,'twitter',?,?,?,1,?,?)`)
    .bind(
      crypto.randomUUID(),
      oauth.subject,
      user.id,
      await sealToken(env, oauth.token),
      expired,
      expired,
      expired,
    )
    .run();
  expect(await deletionConfirmation(cookie)).toMatchObject({
    verified: true,
    additionalProvider: "twitter",
  });
  const flow = await beginDeletionProviderReauth(cookie, "twitter", oauth.bindings);
  expectTwitterAuthorization(flow.url, "/api/account/login-providers/callback/twitter");
  expect(oauth.calls.lookup).toBe(0);
  expectDeletionProviderReturn(await oauthReturn(flow, { code: "fixture-code" }, oauth.bindings));
  expect(oauth.calls.lookup).toBe(1);
  expect(await deletionConfirmation(cookie)).toEqual({ verified: true, seated: false });
  const result = await submitDeletion(cookie, env.APP_DB, oauth.bindings);
  expect(result.response.status).toBe(202);
  const { receipt } = await result.response.json<{ receipt: string }>();
  await result.cleanup;
  expect(await deletionState(receipt)).toEqual({ status: "complete" });
  expect(oauth.calls.revoke).toBe(1);
  expect(discord.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
});
