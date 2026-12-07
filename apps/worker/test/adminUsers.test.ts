import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";
import { adminUsersContract, avatarPresetIds, avatarPresetUrl } from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/privacy";
import { afterEach, beforeAll, expect, test } from "vitest";
import { accountFixture, markGoogleSession, origin } from "./accountFixtures";
import worker from "../src/worker";
import type { AdminEnv } from "../src/admin/auth";
import { readAdminUsers } from "../src/admin/users";

const db = (env as typeof env & { ADMIN_USERS_TEST_DB: D1Database }).ADMIN_USERS_TEST_DB;
const createdAt = "2026-10-02T15:38:11.458Z";
const createdAtMs = Date.parse(createdAt);
const uploadedAvatarId = "10000000-0000-4000-8000-000000000001";
const presetId = avatarPresetIds[0];
const context = { waitUntil() {} } as unknown as ExecutionContext;

beforeAll(async () => {
  await applyD1Migrations(
    db,
    (env as typeof env & { TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] })
      .TEST_MIGRATIONS,
  );
});

afterEach(async () => {
  await db.batch([db.prepare("DELETE FROM guest_account_merges"), db.prepare("DELETE FROM user")]);
});

function userInsert({
  id,
  name = id,
  username = id,
  anonymous = 1,
  completed = 1,
  profileId = crypto.randomUUID(),
  date = createdAt,
}: {
  id: string;
  name?: string;
  username?: string | null;
  anonymous?: number | null;
  completed?: number;
  profileId?: string | null;
  date?: string;
}) {
  return db
    .prepare(`INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,
      isAnonymous,username,profileCompleted,publicProfileId,image,avatarPresetId)
      VALUES (?,?,?,1,?,?,?,?,?,?,'https://provider.example/secret.png',?)`)
    .bind(
      id,
      name,
      `${id}@example.test`,
      date,
      date,
      anonymous,
      username,
      completed,
      profileId,
      presetId,
    );
}

function providerInsert(
  id: string,
  provider: "google" | "discord" | "other",
  lastLogin: number | null = null,
  added = 0,
) {
  return db
    .prepare(`INSERT INTO account (id,accountId,providerId,userId,createdAt,updatedAt,
      accessToken,addedLoginProvider,last_login_at_ms) VALUES (?,?,?,?,?,?,'private-token',?,?)`)
    .bind(
      `${id}:${provider}`,
      `${id}:private-subject`,
      provider,
      id,
      createdAt,
      createdAt,
      added,
      lastLogin,
    );
}

async function admin() {
  const owner = await accountFixture(true, crypto.randomUUID(), db);
  await markGoogleSession(owner.token, db);
  return {
    ...owner,
    bindings: { ...env, APP_DB: db, ADMIN_ACCOUNT_IDS: JSON.stringify([owner.id]) },
  };
}

function request(bindings: AdminEnv, path: string, cookie?: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (cookie) headers.set("Cookie", cookie);
  return worker.fetch(new Request(origin + path, { ...init, headers }), bindings, context);
}

async function getPage(owner: Awaited<ReturnType<typeof admin>>, params: string) {
  const response = await request(
    owner.bindings,
    `${adminUsersContract.path}?${params}`,
    owner.cookie,
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return adminUsersContract.response.parse(await response.json());
}

function observePageQuery() {
  const plan: string[] = [];
  const rowsRead: number[] = [];
  const database = {
    prepare(sql: string) {
      return {
        bind(...values: number[]) {
          return {
            async all() {
              const { results } = await db
                .prepare(`EXPLAIN QUERY PLAN ${sql}`)
                .bind(...values)
                .all<{ detail: string }>();
              plan.push(...results.map(({ detail }) => detail));
              const page = await db
                .prepare(sql)
                .bind(...values)
                .all();
              rowsRead.push(page.meta.rows_read);
              return page;
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  return { database, plan, rowsRead };
}

test("両タブの先頭と同時刻の続きは実クエリで索引の範囲を検索する", async () => {
  await db
    .prepare(`WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<2520)
    INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,isAnonymous)
    SELECT 'u'||i,'u'||i,'u'||i||'@example.test',0,
      CASE WHEN i%2=0 THEN '2026-10-02T15:38:11.458Z'
           ELSE '2026-10-03T00:38:11.458+09:00' END,
      '2026-10-03T00:00:00.000Z', CASE WHEN i<=120 THEN NULL ELSE 1 END FROM ids`)
    .run();
  await db
    .prepare(`INSERT INTO account (id,userId,providerId,accountId,createdAt,updatedAt)
    SELECT id,id,'google',id,createdAt,updatedAt FROM user WHERE isAnonymous IS NULL`)
    .run();
  const index = "user_admin_status_created_at_idx";
  for (const [status, last, boundary] of [
    ["linked", 120, 65],
    ["unlinked", 2520, 1500],
  ] as const) {
    const rowId = async (id: number) =>
      (await db
        .prepare("SELECT rowid FROM user WHERE id=?")
        .bind(`u${id}`)
        .first<number>("rowid"))!;
    for (const cursor of [null, { createdAtMs, rowId: await rowId(boundary) }]) {
      const { database, plan } = observePageQuery();
      const page = await readAdminUsers(database, { status, cursor });
      expect(page.users).toHaveLength(50);
      expect(page.nextCursor).not.toBeNull();
      expect(page.users[0]).toMatchObject({
        name: `u${cursor ? boundary - 1 : last}`,
        createdAtMs,
      });
      expect(plan).toContain(
        `SEARCH u USING INDEX ${index} (${cursor ? "<expr>=? AND <expr><?" : "<expr>=?"})`,
      );
      expect(plan.some((detail) => /^SCAN u\b/.test(detail))).toBe(false);
      if (cursor)
        expect(plan).toContain(`SEARCH u USING INDEX ${index} (<expr>=? AND <expr>=? AND rowid<?)`);
      else expect(plan.some((detail) => detail.includes("USE TEMP B-TREE"))).toBe(false);
    }
  }
});

test("統計収集後も連携済みのページ取得で連携表全体を読まない", async () => {
  const linkedUsers = 1000;
  await db
    .prepare(`WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<?1)
    INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,isAnonymous)
    SELECT 'stats-'||i,'名前','stats-'||i||'@example.test',0,
      strftime('%Y-%m-%dT%H:%M:%fZ', (?2+i/20)/1000.0, 'unixepoch'),
      '2026-10-03T00:00:00.000Z', CASE WHEN i%10=0 THEN NULL ELSE 1 END FROM ids`)
    .bind(linkedUsers * 10, createdAtMs)
    .run();
  await db
    .prepare(`INSERT INTO account (id,userId,providerId,accountId,createdAt,updatedAt)
    SELECT id,id,'google',id,createdAt,updatedAt FROM user WHERE isAnonymous IS NULL`)
    .run();
  await db.prepare("ANALYZE").run();

  const first = observePageQuery();
  const page = await readAdminUsers(first.database, { status: "linked", cursor: null });
  const query = adminUsersContract.query.parse({ status: "linked", cursor: page.nextCursor });
  const second = observePageQuery();
  const nextPage = await readAdminUsers(second.database, query);
  expect(page.users).toHaveLength(50);
  expect(nextPage.users).toHaveLength(50);
  for (const { rowsRead } of [first, second]) {
    expect(rowsRead).toHaveLength(1);
    expect(rowsRead[0]).toBeLessThan(linkedUsers);
  }
});

test("一覧は管理者認証を通し、すべての応答をキャッシュさせない", async () => {
  const owner = await admin();
  const other = await accountFixture(true, crypto.randomUUID(), db);
  const guest = await request(owner.bindings, "/api/account/guest", undefined, {
    method: "POST",
    headers: {
      Origin: origin,
      "X-Legal-Consent": legalVersion,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: "ゲスト" }),
  });
  expect(guest.status).toBe(201);
  const guestCookie = guest.headers.getSetCookie()[0]!.split(";")[0]!;
  const failOnList = new Proxy(db, {
    get(target, key) {
      if (key === "prepare")
        return (sql: string) => {
          if (sql.includes("last_login_at_ms")) throw new Error("DB unavailable");
          return target.prepare(sql);
        };
      const property = Reflect.get(target, key);
      return typeof property === "function" ? property.bind(target) : property;
    },
  });
  const path = `${adminUsersContract.path}?status=unlinked`;
  for (const [expected, bindings, url, cookie] of [
    [401, owner.bindings, adminUsersContract.path, undefined],
    [401, owner.bindings, path, guestCookie],
    [403, owner.bindings, path, other.cookie],
    [503, { ...owner.bindings, ADMIN_ACCOUNT_IDS: "[]" }, path, owner.cookie],
    [503, { ...owner.bindings, APP_DB: failOnList }, path, owner.cookie],
    [400, owner.bindings, adminUsersContract.path, owner.cookie],
    [400, owner.bindings, `${path}&status=linked`, owner.cookie],
    [400, owner.bindings, `${path}&cursor=invalid`, owner.cookie],
    [400, owner.bindings, `${path}&cursor=linked:10:2`, owner.cookie],
  ] as const) {
    const response = await request(bindings, url, cookie);
    expect(response.status).toBe(expected);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  }
  expect((await getPage(owner, "status=unlinked")).users).toHaveLength(1);
});

test("連携状態・退会・統合を判定し、現在の公開情報とTB-266の日時だけを返す", async () => {
  const owner = await admin();
  const ownerId = (await db
    .prepare("SELECT publicProfileId FROM user WHERE id=?")
    .bind(owner.id)
    .first<string>("publicProfileId"))!;
  const guestId = crypto.randomUUID();
  const promotedId = crypto.randomUUID();
  const lastLoginAtMs = Date.parse("2026-11-07T15:00:00.000Z");
  await db.batch([
    providerInsert(owner.id, "google"),
    db.prepare("UPDATE user SET createdAt=?,isTestUser=1 WHERE id=?").bind(createdAt, owner.id),
    userInsert({
      id: "promoted",
      anonymous: 0,
      profileId: promotedId,
      username: "guest_0123456789abcd",
    }),
    providerInsert("promoted", "discord", lastLoginAtMs),
    providerInsert("promoted", "google", lastLoginAtMs + 1, 1),
    db
      .prepare("UPDATE user SET guestRegisteredAt=?,avatarKey=? WHERE id='promoted'")
      .bind(lastLoginAtMs - 1, `avatars/${uploadedAvatarId}.webp`),
    userInsert({ id: "incomplete", anonymous: 0, completed: 0, username: null, name: "" }),
    providerInsert("incomplete", "google"),
    userInsert({ id: "missing_uuid", anonymous: null, profileId: null }),
    providerInsert("missing_uuid", "discord"),
    userInsert({ id: "invalid_profile", anonymous: 0, username: "x" }),
    providerInsert("invalid_profile", "google"),
    userInsert({ id: "invalid_uuid", anonymous: 0, profileId: "broken" }),
    providerInsert("invalid_uuid", "google"),
    userInsert({ id: "guest_no_username", username: null, profileId: guestId }),
    userInsert({ id: "cancelled", completed: 0, profileId: null }),
    providerInsert("cancelled", "other"),
    db
      .prepare("INSERT INTO guest_sessions VALUES ('expired','cancelled',?,NULL)")
      .bind(createdAtMs),
    db
      .prepare(`INSERT INTO guest_oauth_flows
      (state,guest_id,guest_token_hash,provider,started_at_ms,expires_at_ms,target_id)
      VALUES ('pending','cancelled','expired','google',?,?,?)`)
      .bind(createdAtMs, lastLoginAtMs, owner.id),
    userInsert({ id: "with_provider" }),
    providerInsert("with_provider", "google"),
    userInsert({ id: "without_provider", anonymous: 0 }),
    userInsert({ id: "merged" }),
    db
      .prepare("INSERT INTO guest_account_merges VALUES ('merged','promoted',?)")
      .bind(lastLoginAtMs),
    userInsert({ id: "withdrawn", anonymous: 0 }),
    providerInsert("withdrawn", "discord"),
    userInsert({ id: "withdrawn_guest" }),
    acceptDeletion("withdrawn"),
    acceptDeletion("withdrawn_guest"),
  ]);

  const linked = await getPage(owner, "status=linked");
  expect(linked.users.map(({ name }) => name)).toEqual([
    "invalid_uuid",
    "invalid_profile",
    "missing_uuid",
    null,
    "promoted",
    "登録名",
  ]);
  expect(linked.users.slice(0, 4).map(({ profileId }) => profileId)).toEqual([
    null,
    null,
    null,
    null,
  ]);
  expect(linked.users[3]).toMatchObject({ username: null, lastLoginAtMs: null });
  expect(linked.users[4]).toEqual({
    name: "promoted",
    username: "guest_0123456789abcd",
    avatarUrl: `/api/avatars/${uploadedAvatarId}`,
    profileId: promotedId,
    createdAtMs,
    lastLoginAtMs,
  });
  expect(linked.users[5]).toMatchObject({
    username: owner.username,
    profileId: ownerId,
    createdAtMs,
  });
  const unlinked = await getPage(owner, "status=unlinked");
  expect(unlinked).toEqual({
    users: [
      {
        name: "cancelled",
        username: "cancelled",
        avatarUrl: avatarPresetUrl(presetId),
        profileId: null,
        createdAtMs,
        lastLoginAtMs: null,
      },
      {
        name: "guest_no_username",
        username: null,
        avatarUrl: avatarPresetUrl(presetId),
        profileId: guestId,
        createdAtMs,
        lastLoginAtMs: null,
      },
    ],
    nextCursor: null,
  });
  await db.prepare("DELETE FROM guest_oauth_flows WHERE state='pending'").run();
  expect(await getPage(owner, "status=unlinked")).toEqual(unlinked);
  expect(
    await db.prepare("SELECT publicProfileId FROM user WHERE id='missing_uuid'").first(),
  ).toEqual({ publicProfileId: null });
  expect(await db.prepare("SELECT id FROM user WHERE id='withdrawn'").first()).toEqual({
    id: "withdrawn",
  });
  await db.batch([
    db.prepare("UPDATE user SET username='renamed' WHERE id='promoted'"),
    userInsert({ id: "another", anonymous: 0, username: "guest_0123456789abcd" }),
    providerInsert("another", "google"),
  ]);
  for (const [profileId, name, username] of [
    [promotedId, "promoted", "renamed"],
    [guestId, "guest_no_username", null],
  ]) {
    const response = await request(
      owner.bindings,
      `/api/player-profile?source=profile&profileId=${profileId}&game=four-reversi`,
    );
    expect(response.status).toBe(200);
    const profile = await response.json();
    expect(profile).toMatchObject({ profileId, name, username });
    expect(profile).not.toHaveProperty("createdAtMs");
    expect(profile).not.toHaveProperty("lastLoginAtMs");
  }
});

function acceptDeletion(id: string) {
  return db
    .prepare("INSERT INTO deleted_accounts (id,requested_at_ms,receipt_hash) VALUES (?,?,?)")
    .bind(id, createdAtMs, crypto.randomUUID());
}

test("作成日時・同時刻の境界でページを分け、続きの取得には直近の退会と昇格を反映する", async () => {
  const owner = await admin();
  expect(await getPage(owner, "status=unlinked")).toEqual({ users: [], nextCursor: null });
  const ids = Array.from({ length: 53 }, (_, index) => `page_${index}`);
  await db.batch(ids.slice(0, 50).map((id) => userInsert({ id })));
  const exactlyFull = await getPage(owner, "status=unlinked");
  expect(exactlyFull.users.map(({ name }) => name)).toEqual(ids.slice(0, 50).reverse());
  expect(exactlyFull.nextCursor).toBeNull();
  await userInsert({ id: ids[50]! }).run();
  const firstOf51 = await getPage(owner, "status=unlinked");
  expect(firstOf51.nextCursor).not.toBeNull();
  expect(
    (await getPage(owner, `status=unlinked&cursor=${firstOf51.nextCursor}`)).users,
  ).toMatchObject([{ name: ids[0] }]);

  await db.batch([
    userInsert({ id: ids[51]! }),
    userInsert({ id: ids[52]! }),
    userInsert({ id: "older", date: "2025-10-02T15:38:11.458Z" }),
  ]);
  const first = await getPage(owner, "status=unlinked");
  expect(first.users.map(({ name }) => name)).toEqual(ids.slice(3).reverse());
  const next = `status=unlinked&cursor=${first.nextCursor}`;
  const continued = await getPage(owner, next);
  expect(continued.users.map(({ name }) => name)).toEqual([...ids.slice(0, 3).reverse(), "older"]);
  expect(continued.nextCursor).toBeNull();

  await db.batch([
    db.prepare("DELETE FROM user WHERE id=?").bind(ids[3]),
    userInsert({ id: "new_tie" }),
    userInsert({ id: "newer", date: "2026-10-03T15:38:11.458Z" }),
    db.prepare("UPDATE user SET isAnonymous=0 WHERE id=?").bind(ids[2]),
    providerInsert(ids[2]!, "google"),
    acceptDeletion(ids[1]!),
  ]);
  expect((await getPage(owner, next)).users.map(({ name }) => name)).toEqual([ids[0], "older"]);
  expect(
    (await getPage(owner, "status=unlinked")).users.slice(0, 2).map(({ name }) => name),
  ).toEqual(["newer", "new_tie"]);
  expect((await getPage(owner, "status=linked")).users.map(({ name }) => name)).toEqual([ids[2]]);
});
