import { legalVersion } from "@tetraboard/protocol/privacy";
import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { createAuth } from "../src/adapters/account/auth";
import { unsealToken } from "../src/adapters/account/authTokens";
import { humanFixtureRecord, writeOutcomeFixture } from "./matchFixtures";
import { guest } from "./guestAccountsFixtures";
import { accountFixture, origin } from "./accountFixtures";
import {
  authPost,
  authRequest,
  beginLegacyLink,
  beginLink,
  beginNormal,
  createOAuthProfile,
  credentialOwner,
  expectLinkResult,
  issuedSession,
  linkPost,
  listProviders,
  mockProviderHTTP,
  oauthReturn,
  ownSessionPath,
  providerPath,
  readNextLink,
  registeredFixture,
  rowCount,
} from "./loginProviderFixtures";

afterEach(() => vi.restoreAllMocks());

const appGet = (path: string, cookie: string, query = "") =>
  authRequest(`/api${path}${query}`, { headers: { Cookie: cookie } });

async function recordsFor(cookie: string, match: string, profileId: string) {
  const paths = [
    ownSessionPath.slice(4),
    "/account/stats",
    "/account/matches?mode=singles",
    `/account/matches/${match}`,
    `/players/${profileId}/game-ratings`,
    `/player-profile?source=profile&game=four-reversi&profileId=${profileId}&includeBadges=1`,
  ];
  return Promise.all(
    paths.map(async (path) => {
      const response = await appGet(path, cookie);
      expect(response.status, path).toBe(200);
      return response.json();
    }),
  );
}

async function prepareRecords(accountId: string) {
  const matches = Array.from({ length: 5 }, (_, index) => humanFixtureRecord(accountId, index + 1));
  for (const match of matches) await writeOutcomeFixture(env.APP_DB, match);
  const match = matches[4];
  await env.APP_DB.batch([
    env.APP_DB.prepare(
      "INSERT INTO skill_rating_changes VALUES('four-reversi',?,?,25,8.3,28,7.1,5,5)",
    ).bind(match.id, accountId),
    env.APP_DB.prepare(
      "INSERT OR IGNORE INTO account_badge_awards VALUES(?,'four-reversi','games',1,5,0,?)",
    ).bind(accountId, match.id),
  ]);
  return match.id;
}

async function registerDiscord(oauth: Awaited<ReturnType<typeof mockProviderHTTP>>) {
  const profile = createOAuthProfile("discord");
  const login = await oauth.callback(await beginNormal("discord"), profile);
  expect(new URL(login.headers.get("Location")!, origin).pathname).toBe("/account/setup");
  const cookie = issuedSession(login);
  const id = (await credentialOwner(profile))!;
  const form = new FormData();
  form.set("name", "登録プロフィール");
  form.set("username", `t_${crypto.randomUUID().slice(0, 8)}`);
  form.set("avatarAction", "keep");
  form.set("consentVersion", legalVersion);
  expect(
    (
      await authRequest("/api/account/setup", {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie },
        body: form,
      })
    ).status,
  ).toBe(200);
  return { id, cookie, profile };
}

test.each(["google", "discord"] as const)(
  "%s から追加し、両方の通常ログインで本人のプロフィール・戦績・棋譜・レート・バッジを保持する",
  async (source) => {
    const target = source === "google" ? "discord" : "google";
    const oauth = await mockProviderHTTP();
    const original =
      source === "google" ? await registeredFixture(source) : await registerDiscord(oauth);
    const added = createOAuthProfile(target);
    const lastLogin = () =>
      env.APP_DB.prepare(
        "SELECT last_login_at_ms FROM account WHERE userId=? AND addedLoginProvider=0",
      )
        .bind(original.id)
        .first<number>("last_login_at_ms");
    const initialLogin = await lastLogin();
    const profileId = (await env.APP_DB.prepare("SELECT publicProfileId FROM user WHERE id=?")
      .bind(original.id)
      .first<string>("publicProfileId"))!;
    const match = await prepareRecords(original.id);
    const before = await recordsFor(original.cookie, match, profileId);
    expect(JSON.stringify(before[2])).toContain(match);
    expect(JSON.stringify(before[1])).toContain('"total":5');
    expect(before[4]).toMatchObject({
      games: { "four-reversi": { status: "rated", rating: 1650 } },
    });
    expect(JSON.stringify(before[5])).toContain('"games"');
    expect(await (await listProviders(original.cookie)).json()).toEqual({
      providers: [source],
      profileId,
    });
    const counts = await Promise.all(
      ["user", "session", "legal_consents", "guest_oauth_flows"].map((table) =>
        rowCount(table as "user" | "session" | "legal_consents" | "guest_oauth_flows"),
      ),
    );

    const flow = await beginLink(target, original.cookie);
    expect(flow.url.href).toMatch(
      target === "google"
        ? /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/
        : /^https:\/\/discord\.com\/api\/oauth2\/authorize\?/,
    );
    expect(flow.url.searchParams.get("code_challenge_method")).toBe("S256");
    expectLinkResult(await oauth.callback(flow, added), "linked", flow);
    expect(await lastLogin()).toBe(initialLogin);
    expect(
      await Promise.all([
        rowCount("user"),
        rowCount("session"),
        rowCount("legal_consents"),
        rowCount("guest_oauth_flows"),
      ]),
    ).toEqual(counts);
    expect(await (await listProviders(original.cookie)).json()).toEqual({
      providers: ["google", "discord"],
      profileId,
    });
    expect(await (await linkPost({ provider: target }, original.cookie)).json()).toEqual({
      status: "already_linked",
    });
    expectLinkResult(await oauth.callback(flow, added), "restart", null);
    const credentials = await env.APP_DB.prepare(
      "SELECT userId,accountId,accessToken,refreshToken,idToken,addedLoginProvider FROM account WHERE userId=? ORDER BY addedLoginProvider",
    )
      .bind(original.id)
      .all<{ accessToken: string }>();
    expect(credentials.results).toMatchObject([
      {
        userId: original.id,
        accountId: original.profile.subject,
        addedLoginProvider: 0,
        ...(source === "google" ? { accessToken: null } : {}),
      },
      {
        userId: original.id,
        accountId: added.subject,
        addedLoginProvider: 1,
        refreshToken: null,
        idToken: null,
      },
    ]);
    expect(credentials.results[1].accessToken).not.toContain(added.token);
    expect(await unsealToken(env, credentials.results[1].accessToken)).toContain(added.token);

    expect((await authPost("/api/auth/sign-out", {}, original.cookie)).status).toBe(200);
    expect((await listProviders(original.cookie)).status).toBe(401);
    for (const providerProfile of [original.profile, added]) {
      const login = await oauth.callback(
        await beginNormal(providerProfile.provider),
        providerProfile,
      );
      expect(login.status).toBe(302);
      expect(new URL(login.headers.get("Location")!, origin).pathname).toBe("/account");
      const cookie = issuedSession(login);
      expect(cookie).not.toBe("");
      const session = await createAuth(env).api.getSession({
        headers: new Headers({ Cookie: cookie }),
      });
      expect(session?.user.id).toBe(original.id);
      expect(await lastLogin()).toBe(session!.session.createdAt.getTime());
      const timestamps = await env.APP_DB.prepare(
        "SELECT addedLoginProvider,last_login_at_ms FROM account WHERE userId=? ORDER BY addedLoginProvider",
      )
        .bind(original.id)
        .all();
      expect(timestamps.results).toEqual([
        { addedLoginProvider: 0, last_login_at_ms: session!.session.createdAt.getTime() },
        { addedLoginProvider: 1, last_login_at_ms: null },
      ]);
      expect(await recordsFor(cookie, match, profileId)).toEqual(before);
      expect((await authPost("/api/auth/sign-out", {}, cookie)).status).toBe(200);
    }
    expect(await rowCount("user")).toBe(counts[0]);
    expect(
      (
        await env.APP_DB.prepare("SELECT account_id FROM account_match_history WHERE match_id=?")
          .bind(match)
          .all()
      ).results,
    ).toEqual([{ account_id: original.id }]);
    expect(
      (
        await env.APP_DB.prepare("SELECT account_id FROM skill_rating_changes WHERE match_id=?")
          .bind(match)
          .all()
      ).results,
    ).toEqual([{ account_id: original.id }]);
    expect(
      (
        await env.APP_DB.prepare("SELECT account_id FROM account_badge_awards WHERE match_id=?")
          .bind(match)
          .all()
      ).results,
    ).toEqual([{ account_id: original.id }]);
  },
);

test("GET・POSTの登録者境界と409コード。確認が重なるとゲスト引き継ぎを優先する", async () => {
  const oauth = await mockProviderHTTP();
  const anon = await guest();
  const account = await registeredFixture("google", false);
  const post = (cookie: string, input = { provider: "discord" } as Record<string, unknown>) =>
    linkPost(input, cookie);
  for (const cookie of ["", anon.cookie]) {
    expect((await listProviders(cookie)).status).toBe(401);
    expect((await post(cookie)).status).toBe(401);
  }
  for (const response of [await listProviders(account.cookie), await post(account.cookie)]) {
    expect(response.status).toBe(409);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ code: "profile_setup_required", profileId: null });
  }

  const signed = await oauth.callback(
    await beginNormal("google", undefined, env, anon.cookie),
    account.profile,
  );
  expect(signed.headers.get("Location")).toBe("/account?guestMerge=1");
  const combined = `${issuedSession(signed)}; ${anon.cookie}`;
  const { user } = await (
    await appGet("/account/session", issuedSession(signed))
  ).json<{
    user: { profileId: string; profileCompleted: boolean };
  }>();
  expect(user.profileCompleted).toBe(false);
  for (const response of [await listProviders(combined), await post(combined)]) {
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      code: "guest_merge_pending",
      profileId: user.profileId,
    });
  }

  const ready = await registeredFixture("discord");
  expect(
    (
      await authPost(
        `${providerPath}/link`,
        { provider: "google" },
        ready.cookie,
        env,
        "https://evil.test",
      )
    ).status,
  ).toBe(403);
  for (const input of [{ provider: "google", userId: ready.id }, { provider: "github" }, {}])
    expect((await post(ready.cookie, input)).status).toBe(400);
  expect(
    (
      await linkPost({ provider: "google" }, ready.cookie, {
        ...env,
        GOOGLE_CLIENT_ID: "",
      })
    ).status,
  ).toBe(503);
  const unrelatedGuest = await guest();
  const both = `${ready.cookie}; ${unrelatedGuest.cookie}`;
  expect(await (await listProviders(both)).json()).toMatchObject({ providers: ["discord"] });
  const flow = await beginLink("google", both);
  expectLinkResult(await oauthReturn(flow, { error: "access_denied" }), "cancelled");
  expect(await (await appGet("/account/session", unrelatedGuest.cookie)).json()).toMatchObject({
    user: { isGuest: true },
  });
});

test("外部ID競合は追加先の認証完了時だけ通知し、同一メールだけの通常ログインでは連携しない", async () => {
  const oauth = await mockProviderHTTP();
  const owner = await registeredFixture("discord");
  const other = await registeredFixture("google");
  const before = await env.APP_DB.prepare("SELECT * FROM account WHERE userId IN (?,?) ORDER BY id")
    .bind(owner.id, other.id)
    .all();
  const flow = await beginLink("discord", other.cookie);
  expectLinkResult(await oauth.callback(flow, owner.profile), "in_use", flow);
  expect(await credentialOwner(owner.profile)).toBe(owner.id);
  expect(await (await listProviders(other.cookie)).json()).toMatchObject({ providers: ["google"] });

  const unlinked = createOAuthProfile("discord", other.profile.email);
  const login = await oauth.callback(await beginNormal("discord"), unlinked);
  expect(new URL(login.headers.get("Location")!, origin).searchParams.get("error")).toBe(
    "account_not_linked",
  );
  expect(issuedSession(login)).toBe("");
  expect(await credentialOwner(unlinked)).toBeNull();
  expect(
    await env.APP_DB.prepare("SELECT * FROM account WHERE userId IN (?,?) ORDER BY id")
      .bind(owner.id, other.id)
      .all()
      .then((r) => r.results),
  ).toEqual(before.results);
  expect(oauth.revoked).toEqual([]);
});

test("取消・別人・欠落メール・期限切れ・ログアウト・照合 Cookie 不一致では連携しない", async () => {
  const oauth = await mockProviderHTTP();
  const original = await registeredFixture("google");
  const other = await accountFixture();
  const candidate = createOAuthProfile("discord");
  const flow = await beginLink("discord", original.cookie);
  const expired = await beginLink("discord", original.cookie);
  expectLinkResult(await oauth.callback({ ...flow, binding: "" }, candidate), "restart");
  const wrongBinding = expired.binding.replace(expired.attemptId, flow.attemptId);
  expectLinkResult(await oauth.callback({ ...flow, binding: wrongBinding }, candidate), "restart");
  expectLinkResult(await oauth.callback({ ...flow, session: other.cookie }, candidate), "restart");
  const wrongPath = new URL(flow.url);
  wrongPath.searchParams.set("redirect_uri", `${origin}${providerPath}/callback/google`);
  expectLinkResult(
    await oauthReturn({ ...flow, url: wrongPath }, { code: "private-code" }),
    "restart",
  );
  expectLinkResult(await oauth.callback(flow, { ...candidate, email: null }), "unavailable", flow);
  await env.APP_DB.prepare("UPDATE login_provider_links SET expires_at_ms=0 WHERE id=?")
    .bind(expired.attemptId)
    .run();
  expectLinkResult(await oauth.callback(expired, candidate), "restart");
  const cancelled = await beginLink("discord", original.cookie);
  expectLinkResult(
    await oauthReturn(cancelled, {
      error: "access_denied",
      error_description: "private-provider-error",
    }),
    "cancelled",
    cancelled,
  );
  expect(await credentialOwner(candidate)).toBeNull();
  expect(await (await listProviders(original.cookie)).json()).toMatchObject({
    providers: ["google"],
  });
  expect(await (await listProviders(other.cookie)).json()).toMatchObject({ providers: [] });
  const signedOut = await beginLink("discord", original.cookie);
  expect((await authPost("/api/auth/sign-out", {}, original.cookie)).status).toBe(200);
  expectLinkResult(await oauth.callback(signedOut, candidate), "restart", null);
  expect(await credentialOwner(candidate)).toBeNull();
});

test("同じ本人の追加開始は10分で5回までに制限する", async () => {
  const user = await registeredFixture("google");
  for (let attempt = 0; attempt < 5; attempt++) await beginLink("discord", user.cookie);
  expect((await linkPost({ provider: "discord" }, user.cookie)).status).toBe(503);
});

test("署名された Google ID トークンでも nonce・issuer・audience・有効期限が不正なら追加できない", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("discord");
  const candidate = createOAuthProfile("google");
  for (const claims of [
    { nonce: "wrong" },
    { iss: "https://invalid.test" },
    { aud: "another-client" },
    { exp: Math.floor(Date.now() / 1000) - 60 },
    { exp: undefined },
  ]) {
    const flow = await beginLink("google", user.cookie);
    expectLinkResult(await oauth.callback(flow, { ...candidate, claims }), "unavailable");
  }
  expect(await credentialOwner(candidate)).toBeNull();
  expect(await (await listProviders(user.cookie)).json()).toMatchObject({ providers: ["discord"] });
});

test("同じ本人に発行した別セッションに認可結果を渡しても連携できない", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("discord");
  const candidate = createOAuthProfile("google");
  const target = await beginLink("google", user.cookie);
  const secondSession = issuedSession(
    await oauth.callback(await beginNormal("discord"), user.profile),
  );
  expect(secondSession).not.toBe(user.cookie);
  expectLinkResult(
    await oauth.callback({ ...target, session: secondSession }, candidate),
    "restart",
  );
  expect(await credentialOwner(candidate)).toBeNull();
  expectLinkResult(await oauth.callback(target, candidate), "linked");
  expect(await credentialOwner(candidate)).toBe(user.id);
});

test("配信前に始まった source 段階から、追加先の連携を完了できる", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("google");
  const candidate = createOAuthProfile("discord");
  const wrongPerson = await beginLegacyLink(user, "discord");
  expectLinkResult(
    await oauth.callback(wrongPerson, createOAuthProfile("google")),
    "restart",
    wrongPerson,
  );
  const source = await beginLegacyLink(user, "discord");
  const target = readNextLink(await oauth.callback(source, user.profile), source);
  expect(target.url.searchParams.get("state")).not.toBe(source.url.searchParams.get("state"));
  expect(target.url.searchParams.get("code_challenge_method")).toBe("S256");
  expectLinkResult(await oauth.callback(source, user.profile), "restart", null);
  expectLinkResult(
    await oauth.callback({ ...target, binding: source.binding }, candidate),
    "restart",
  );
  expectLinkResult(await oauth.callback(target, candidate), "linked", target);
  expect(await credentialOwner(candidate)).toBe(user.id);
});
