import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { createRoomContract } from "@tetraboard/protocol";
import { createAuth, type AuthEnv } from "../src/adapters/account/auth";
import { recordLastLogin } from "../src/adapters/account/lastLogin";
import {
  adminAccountTimestampColumns,
  adminAccountVisibleSql,
  type AdminAccountTimestamps,
} from "../src/admin/accountTimestamps";
import { deleteAccountData } from "../src/flows/accountPurge/deletionCleanup";
import { recordOAuthLastLogin } from "../src/routes/recordOAuthLastLogin";
import { accountFixture, origin } from "./accountFixtures";
import { guest, link, trackGuestAccountRooms } from "./guestAccountsFixtures";
import {
  authPost,
  authRequest,
  beginNormal,
  createOAuthProfile,
  issuedSession,
  mockProviderHTTP,
  oauthReturn,
  registeredFixture,
} from "./loginProviderFixtures";
import { tombstone } from "./privacyFixtures";

const rooms = trackGuestAccountRooms();

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const lastLogin = (id: string) =>
  env.APP_DB.prepare("SELECT last_login_at_ms FROM account WHERE userId=? AND addedLoginProvider=0")
    .bind(id)
    .first<number>("last_login_at_ms");

async function issuedIdentity(response: Response) {
  expect(response.status).toBe(302);
  const cookie = issuedSession(response);
  expect(cookie).not.toBe("");
  const identity = await createAuth(env).api.getSession({
    headers: new Headers({ Cookie: cookie }),
  });
  expect(identity).not.toBeNull();
  expect(identity!.user).not.toHaveProperty("last_login_at_ms");
  expect(identity!.user).not.toHaveProperty("lastLoginAtMs");
  return { ...identity!, cookie };
}

function interceptWrite(
  beforeWrite: () => void | Promise<void>,
  prefix = "UPDATE account SET last_login_at_ms=",
): AuthEnv {
  const db = env.APP_DB;
  return {
    ...env,
    APP_DB: new Proxy(db, {
      get(target, name) {
        if (name === "prepare")
          return (sql: string) => {
            const statement = target.prepare(sql);
            if (!sql.startsWith(prefix)) return statement;
            return {
              bind(...values: unknown[]) {
                const bound = statement.bind(...values);
                return {
                  async run() {
                    await beforeWrite();
                    return bound.run();
                  },
                };
              },
            };
          };
        const value = Reflect.get(target, name, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }),
  };
}

test.each(["google", "discord"] as const)(
  "%s OAuthの初回・再ログインをCookieの発行時刻で記録し、旧Cookieだけの応答やログアウトでは更新しない",
  async (provider) => {
    const oauth = await mockProviderHTTP();
    const now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const profile = createOAuthProfile(provider);
    const first = await oauth.callback(await beginNormal(provider), profile);
    expect(new URL(first.headers.get("Location")!, origin).pathname).toBe("/account/setup");
    const initial = await issuedIdentity(first);
    expect(await lastLogin(initial.user.id)).toBe(initial.session.createdAt.getTime());
    const destination = provider === "google" ? "admin" : undefined;
    vi.setSystemTime(now + 1000);
    const returning = await beginNormal(provider, destination, env, initial.cookie);
    const second = await oauth.callback(returning, profile);
    expect(new URL(second.headers.get("Location")!, origin).pathname).toBe(
      destination ? "/admin" : "/account",
    );
    const current = await issuedIdentity(second);
    expect(current.session.id).not.toBe(initial.session.id);
    expect(current.user.id).toBe(initial.user.id);
    expect(await lastLogin(current.user.id)).toBe(now + 1000);

    vi.setSystemTime(now + 2000);
    const cancelled = await beginNormal(provider, undefined, env, current.cookie);
    for (const response of [
      await oauthReturn(cancelled, { error: "access_denied" }),
      await oauthReturn(returning, { code: "replayed" }),
      await oauthReturn(cancelled, { state: "invalid", code: "invalid" }),
      await oauthReturn(await beginNormal(provider, undefined, env, current.cookie), {
        code: "invalid",
      }),
    ]) {
      expect(new URL(response.headers.get("Location")!, origin).pathname).toBe("/login");
      expect(issuedSession(response)).toBe("");
    }
    const viewing = await authRequest("/api/account/session", {
      headers: { Cookie: current.cookie },
    });
    expect(viewing.status).toBe(200);
    expect(await viewing.text()).not.toMatch(/last_login_at_ms|lastLoginAtMs/);
    expect((await authPost("/api/auth/sign-out", {}, current.cookie)).status).toBe(200);
    expect(await lastLogin(current.user.id)).toBe(now + 1000);
  },
);

test("成功先の応答でも今回のセッションと異なるCookie・消去Cookieでは記録しない", async () => {
  const current = await registeredFixture("google");
  const previous = await registeredFixture("google");
  const auth = createAuth(env);
  const identity = await auth.api.getSession({ headers: new Headers({ Cookie: current.cookie }) });
  const request = new Request(`${origin}/api/auth/callback/google?state=used`, {
    headers: { Cookie: current.cookie },
  });
  await env.APP_DB.prepare("UPDATE session SET loginProvider='google' WHERE token IN (?,?)")
    .bind(current.token, previous.token)
    .run();
  const issued = {
    id: identity!.session.id,
    token: current.token,
    provider: "google" as const,
    issuedAtMs: identity!.session.createdAt.getTime(),
    cookieName: current.cookie.split("=")[0]!,
    cookie: `${current.cookie}; Path=/; HttpOnly`,
  };
  for (const cookies of [
    [],
    [previous.cookie],
    [`${current.cookie}; Max-Age=0`],
    [`${current.cookie}invalid`],
    [previous.cookie, issued.cookie],
  ]) {
    const headers = new Headers({ Location: "/account" });
    for (const cookie of cookies) headers.append("Set-Cookie", cookie);
    await recordOAuthLastLogin(request, new Response(null, { status: 302, headers }), env, issued);
  }
  expect(await lastLogin(current.id)).toBeNull();
  expect(await lastLogin(previous.id)).toBeNull();
});

test("発行Cookieが最終応答に残っていても期限切れ・異なるトークン・消えたセッションは記録しない", async () => {
  const current = await registeredFixture("google");
  const id = (await env.APP_DB.prepare("SELECT id FROM session WHERE token=?")
    .bind(current.token)
    .first<string>("id"))!;
  const issued = {
    id,
    token: current.token,
    provider: "google" as const,
    issuedAtMs: Date.now(),
    cookieName: current.cookie.split("=")[0]!,
    cookie: `${current.cookie}; Path=/; HttpOnly`,
  };
  const request = new Request(`${origin}/api/auth/callback/google?state=used`);
  const response = new Response(null, {
    status: 302,
    headers: { Location: "/account", "Set-Cookie": issued.cookie },
  });
  const db = env.APP_DB;
  for (const statement of [
    db.prepare("UPDATE session SET loginProvider='google',expiresAt=0 WHERE id=?").bind(id),
    db
      .prepare("UPDATE session SET expiresAt=?,token=? WHERE id=?")
      .bind(new Date(Date.now() + 60_000).toISOString(), crypto.randomUUID(), id),
    db.prepare("DELETE FROM session WHERE id=?").bind(id),
  ]) {
    await statement.run();
    await recordOAuthLastLogin(request, response, env, issued);
    expect(await lastLogin(current.id)).toBeNull();
  }
});

test("記録だけのDB障害でCookie・成功先を返し、機密を含まない固定ログを出す", async () => {
  const oauth = await mockProviderHTTP();
  const account = await registeredFixture("discord");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const bindings = interceptWrite(() => {
    throw new Error("private D1 details");
  });
  const signedIn = await oauth.callback(await beginNormal("discord"), account.profile, {
    bindings,
  });
  expect(new URL(signedIn.headers.get("Location")!, origin).pathname).toBe("/account");
  expect((await issuedIdentity(signedIn)).user.id).toBe(account.id);
  expect(await lastLogin(account.id)).toBeNull();
  expect(log.mock.calls).toEqual([["Last login could not be recorded"]]);
});

test("セッション発行直後に別の要求で昇格しても新しい所有者へログイン方式と日時を記録する", async () => {
  const g = await guest();
  const created = await authPost("/api/rooms", { game: "reversi", quickPlay: false }, g.cookie);
  const { room, membership } = createRoomContract.response.parse(await created.json());
  rooms.add(room.id);
  const linked = await link(g, false, "discord");
  const profile = createOAuthProfile("discord", `${linked.target.id}@example.test`);
  await env.APP_DB.prepare("UPDATE account SET accountId=? WHERE userId=?")
    .bind(profile.subject, linked.target.id)
    .run();
  const left = await authRequest(`/api/rooms/${room.id}/leave`, {
    method: "POST",
    headers: { Origin: origin, Authorization: `Bearer ${membership.token}`, Cookie: g.cookie },
  });
  expect(left.status).toBe(204);

  const oauth = await mockProviderHTTP();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const pending = oauth.callback(await beginNormal("discord"), profile, {
    bindings: interceptWrite(() => {
      entered.resolve();
      return release.promise;
    }, "UPDATE session SET loginProvider="),
  });
  await Promise.race([
    entered.promise,
    pending.then(() => {
      throw new Error("Expected the session provider write to be pending");
    }),
  ]);
  try {
    const promoted = await authPost("/api/account/guest-merge", {}, linked.headers.Cookie);
    expect(promoted.status).toBe(200);
    expect(await lastLogin(g.id)).toBeNull();
  } finally {
    release.resolve();
    await pending;
  }

  const response = await pending;
  expect(new URL(response.headers.get("Location")!, origin).pathname).toBe("/account");
  const identity = await issuedIdentity(response);
  expect(identity.user.id).toBe(g.id);
  const session = await env.APP_DB.prepare("SELECT loginProvider FROM session WHERE id=?")
    .bind(identity.session.id)
    .first();
  expect(session).toEqual({ loginProvider: "discord" });
  expect(await lastLogin(g.id)).toBe(identity.session.createdAt.getTime());
});

test.each(["newer login", "withdrawal"] as const)(
  "D1書き込みの直前に %s が確定しても遅れた成功通知で値が戻らない",
  async (concurrent) => {
    const oauth = await mockProviderHTTP();
    const account = await registeredFixture("google");
    const now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const initial = await oauth.callback(await beginNormal("google"), account.profile);
    await issuedIdentity(initial);
    expect(await lastLogin(account.id)).toBe(now);
    vi.setSystemTime(now + 1000);

    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const pending = oauth.callback(await beginNormal("google"), account.profile, {
      bindings: interceptWrite(() => {
        entered.resolve();
        return release.promise;
      }),
    });
    await Promise.race([
      entered.promise,
      pending.then(() => {
        throw new Error("Expected the final OAuth write to be pending");
      }),
    ]);
    try {
      vi.setSystemTime(now + 2000);
      if (concurrent === "newer login") {
        const newer = await oauth.callback(await beginNormal("google"), account.profile);
        expect((await issuedIdentity(newer)).session.createdAt.getTime()).toBe(now + 2000);
      } else {
        expect(await tombstone(account.id)).toBe(true);
        const visible = await env.APP_DB.prepare(
          `SELECT ${adminAccountTimestampColumns} FROM user u WHERE ${adminAccountVisibleSql} AND u.id=?`,
        )
          .bind(account.id)
          .first();
        expect(visible).toBeNull();
      }
    } finally {
      release.resolve();
      await pending;
    }
    expect(await lastLogin(account.id)).toBe(concurrent === "newer login" ? now + 2000 : now);
    if (concurrent === "withdrawal") {
      await deleteAccountData(env, account.id);
      expect(
        await env.APP_DB.prepare("SELECT id FROM user WHERE id=?").bind(account.id).first(),
      ).toBeNull();
    }
  },
);

test("管理一覧のD1選択式はゲストと旧登録者にNULLを返し、退会者と統合元を除外する", async () => {
  const [known, legacy, deleted, merged, visitor] = await Promise.all([
    registeredFixture("google"),
    accountFixture(),
    accountFixture(),
    guest("統合前"),
    guest("未連携"),
  ]);
  const id = (await env.APP_DB.prepare("SELECT id FROM session WHERE token=?")
    .bind(known.token)
    .first<string>("id"))!;
  const createdAt = "2026-10-02T15:38:11.458Z";
  await env.APP_DB.batch([
    env.APP_DB.prepare("UPDATE user SET createdAt=? WHERE id IN (?,?,?,?,?)").bind(
      createdAt,
      known.id,
      legacy.id,
      deleted.id,
      merged.id,
      visitor.id,
    ),
    env.APP_DB.prepare("UPDATE session SET loginProvider='google' WHERE id=?").bind(id),
    env.APP_DB.prepare("INSERT INTO guest_account_merges VALUES(?,?,?)").bind(
      merged.id,
      known.id,
      Date.now(),
    ),
  ]);
  expect(await tombstone(deleted.id)).toBe(true);
  const timestamp = (issuedAtMs: number) =>
    recordLastLogin(env, { id, token: known.token, provider: "google", issuedAtMs });
  await timestamp(1000);
  await timestamp(1000);
  await recordLastLogin(env, { id, token: known.token, provider: "discord", issuedAtMs: 2000 });
  const results = await env.APP_DB.prepare(
    `SELECT u.id, ${adminAccountTimestampColumns} FROM user u
    WHERE u.id IN (?,?,?,?,?) AND ${adminAccountVisibleSql}`,
  )
    .bind(known.id, legacy.id, deleted.id, merged.id, visitor.id)
    .all<{ id: string } & AdminAccountTimestamps>();
  expect(Object.fromEntries(results.results.map(({ id, ...row }) => [id, row]))).toEqual({
    [known.id]: { createdAtMs: Date.parse(createdAt), lastLoginAtMs: 1000 },
    [legacy.id]: { createdAtMs: Date.parse(createdAt), lastLoginAtMs: null },
    [visitor.id]: { createdAtMs: Date.parse(createdAt), lastLoginAtMs: null },
  });
});

test("元の登録方法が複数のときは最終ログインの更新と管理一覧の表示を行わない", async () => {
  const account = await registeredFixture("google");
  const duplicate = await registeredFixture("discord");
  const id = (await env.APP_DB.prepare("SELECT id FROM session WHERE token=?")
    .bind(account.token)
    .first<string>("id"))!;
  await env.APP_DB.batch([
    env.APP_DB.prepare("UPDATE account SET userId=?, last_login_at_ms=1000 WHERE userId=?").bind(
      account.id,
      duplicate.id,
    ),
    env.APP_DB.prepare("UPDATE session SET loginProvider='google' WHERE id=?").bind(id),
  ]);
  await recordLastLogin(env, { id, token: account.token, provider: "google", issuedAtMs: 2000 });
  const visible = await env.APP_DB.prepare(
    `SELECT ${adminAccountTimestampColumns} FROM user u WHERE ${adminAccountVisibleSql} AND u.id=?`,
  )
    .bind(account.id)
    .first<AdminAccountTimestamps>();
  expect(visible).toMatchObject({ lastLoginAtMs: null });
  const rows = await env.APP_DB.prepare(
    "SELECT providerId,last_login_at_ms FROM account WHERE userId=? ORDER BY providerId",
  )
    .bind(account.id)
    .all();
  expect(rows.results).toEqual([
    { providerId: "discord", last_login_at_ms: 1000 },
    { providerId: "google", last_login_at_ms: null },
  ]);
});
