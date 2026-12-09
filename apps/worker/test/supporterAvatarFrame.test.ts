import { env as bindings } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import {
  createRoomContract,
  getPlayerProfileContract,
  type AccountProfile,
  type PlayerProfileQueryTarget,
} from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/privacy";
import { expect, test, vi } from "vitest";
import { roomStorageKey } from "../src/adapters/room/games/progressHelpers";
import {
  currentRoomStateVersion,
  roomStateVersionKey,
} from "../src/adapters/room/roomStateVersion";
import { queueDeletionStatements } from "../src/adapters/privacy/deletionRequest";
import { writeMatch } from "../src/flows/matchSave/snapshot";
import { accountFixture } from "./accountFixtures";
import { humanFixtureRecord } from "./matchFixtures";
import {
  db,
  env,
  markDeleted,
  paymentFixtures,
  stripeAccountId,
  supporterPath,
  webRequest,
} from "./paymentFixtures";
import { addEntitlement, batchFrames, profileIdFor, supporter } from "./avatarFrameFixtures";
import { post, registered } from "./supporterOperationFixtures";

paymentFixtures();

const path = `${supporterPath}/avatar-frame`;
const frameSetting = (accountId: string) =>
  db
    .prepare("SELECT enabled FROM supporter_avatar_frames WHERE account_id=?")
    .bind(accountId)
    .first();
const view = (cookie: string, settings = env as Env) =>
  webRequest(path, { headers: { Cookie: cookie } }, settings).response;
async function frameViewerRef(cookie: string) {
  const response = await view(cookie);
  expect(response.status).toBe(200);
  const { viewerRef } = await response.json<{ viewerRef: string }>();
  expect(viewerRef).toEqual(expect.any(String));
  return viewerRef;
}

async function setFrame(
  account: Awaited<ReturnType<typeof registered>>,
  enabled: boolean,
  settings = env as Env,
) {
  const viewerRef = await frameViewerRef(account.cookie);
  return post(account, "avatar-frame", { enabled, viewerRef }, settings);
}

const lookup = (target: PlayerProfileQueryTarget, settings = env as Env) =>
  webRequest(
    `/api/player-profile?${new URLSearchParams({ game: "four-reversi", ...target })}`,
    undefined,
    settings,
  ).response;

async function expectFrame(
  target: PlayerProfileQueryTarget,
  frame?: "gold",
  settings = env as Env,
) {
  const response = await lookup(target, settings);
  expect(response.status).toBe(200);
  const profile = getPlayerProfileContract.response.parse(await response.json());
  expect(profile.kind).toBe("account");
  expect(Object.keys(profile).sort()).toEqual(
    [
      "kind",
      "profileId",
      "name",
      "username",
      "avatarUrl",
      "game",
      "stats",
      ...(frame ? ["avatarFrame"] : []),
      ...("isGuest" in profile ? ["isGuest"] : []),
    ].sort(),
  );
  if (frame) expect(profile).toHaveProperty("avatarFrame", frame);
}

test("公開参照UUID・公開ID・部屋・棋譜から資格のある未設定の本人に金色の枠を返す", async () => {
  const account = await supporter();
  const profileId = await profileIdFor(account.id);
  await expectFrame({ source: "profile", profileId }, "gold");
  await expectFrame({ source: "username", username: account.username }, "gold");

  const record = humanFixtureRecord(account.id, 1);
  await writeMatch(db, record);
  await expectFrame(
    { source: "match", matchId: record.id, playerId: record.participants[0]!.id },
    "gold",
  );

  const roomAccount = await accountFixture(true, account.id, bindings.APP_DB);
  const roomEnv = { ...env, APP_DB: bindings.APP_DB };
  const response = await webRequest(
    "/api/rooms",
    {
      method: "POST",
      headers: { ...roomAccount.headers, "X-Legal-Consent": legalVersion },
      body: JSON.stringify({ mode: "singles", quickPlay: false }),
    },
    roomEnv,
  ).response;
  expect(response.status).toBe(201);
  const { room, membership } = createRoomContract.response.parse(await response.json());
  try {
    await expectFrame(
      {
        source: "room",
        roomId: room.id,
        instanceId: room.instanceId,
        playerId: membership.playerId,
      },
      "gold",
    );
    const target = {
      source: "room",
      roomId: room.id,
      instanceId: room.instanceId,
      playerId: membership.playerId,
    } as const;
    const stub = bindings.GAME_ROOM.getByName(room.id);
    const oldVersion = currentRoomStateVersion - 1;
    const saved = await runInDurableObject(stub, (_, state) => {
      state.storage.kv.put(roomStateVersionKey, oldVersion);
      return state.storage.kv.get(roomStorageKey);
    });
    const batch = await batchFrames([target, { ...target, instanceId: crypto.randomUUID() }]);
    expect(await batch.json()).toEqual([{ avatarFrame: "gold" }, {}]);
    const after = await runInDurableObject(stub, (_, state) => ({
      version: state.storage.kv.get(roomStateVersionKey),
      room: state.storage.kv.get(roomStorageKey),
    }));
    expect(after).toEqual({ version: oldVersion, room: saved });
  } finally {
    await webRequest(
      `/api/rooms/${room.id}/leave`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${membership.token}` },
      },
      roomEnv,
    ).response;
  }
});

test("同じ設定を端末間で読み、期限切れと再加入を経てもオフを保持する", async () => {
  const account = await supporter();
  const target = { source: "profile", profileId: await profileIdFor(account.id) } as const;
  const initial = await view(account.cookie);
  expect(initial.status).toBe(200);
  expect(initial.headers.get("Cache-Control")).toBe("no-store");
  const value = await initial.json<{ available: boolean; enabled: boolean; viewerRef: string }>();
  expect(value).toEqual({
    available: true,
    enabled: true,
    viewerRef: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
  });
  const session = await webRequest("/api/account/session", { headers: account.headers }).response;
  expect(value.viewerRef).toBe(session.headers.get("X-Supporter-Viewer-Ref"));
  expect(await frameSetting(account.id)).toBeNull();

  const saved = await post(account, "avatar-frame", { enabled: false, viewerRef: value.viewerRef });
  expect(saved.status).toBe(200);
  expect(saved.headers.get("Cache-Control")).toBe("no-store");
  const off = { ...value, enabled: false };
  expect(await saved.json()).toEqual(off);
  expect(await (await view(account.cookie)).json()).toEqual(off);
  const secondSession = await accountFixture(true, undefined, db);
  await db
    .prepare("UPDATE session SET userId=? WHERE token=?")
    .bind(account.id, secondSession.token)
    .run();
  const secondView = await (await view(secondSession.cookie)).json<typeof value>();
  expect(secondView).toEqual({ ...off, viewerRef: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/) });
  expect(secondView.viewerRef).not.toBe(off.viewerRef);
  await expectFrame(target);

  await db
    .prepare("UPDATE payment_subscriptions SET member_until_ms=0 WHERE subscription_id=?")
    .bind(account.contract)
    .run();
  expect(await (await view(account.cookie)).json()).toEqual({ ...off, available: false });
  expect(
    (await post(account, "avatar-frame", { enabled: true, viewerRef: value.viewerRef })).status,
  ).toBe(403);
  await expectFrame(target);

  await addEntitlement(account.id, `${account.contract}_rejoined`);
  expect(await (await view(account.cookie)).json()).toEqual(off);
  await expectFrame(target);
  expect(await frameSetting(account.id)).toEqual({ enabled: 0 });

  expect(
    await (
      await post(account, "avatar-frame", { enabled: true, viewerRef: value.viewerRef })
    ).json(),
  ).toEqual(value);
  await expectFrame(target, "gold");
});

test("別タブでログインした本人のCookieに切り替わっても、元の画面からは保存できない", async () => {
  const first = await supporter();
  const current = await supporter();
  expect(await (await view(current.cookie)).json()).toMatchObject({
    available: true,
    enabled: true,
  });
  const response = await post(current, "avatar-frame", {
    enabled: false,
    viewerRef: await frameViewerRef(first.cookie),
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ code: "session_changed" });
  expect(await frameSetting(current.id)).toBeNull();
});

test("資格の期限切れ・未設定の決済・未記録の接続先・初回登録中・退会では公開しない", async () => {
  const account = await supporter();
  const target = { source: "profile", profileId: await profileIdFor(account.id) } as const;
  await expectFrame(target, undefined, { ...env, STRIPE_PRICE_ID: "" } as Env);
  await expectFrame(target, undefined, { ...env, PAYMENT_ACCOUNT_SETUP_ID: stripeAccountId });
  await db.prepare("DELETE FROM payment_stripe_accounts").run();
  await expectFrame(target);
  expect(await (await view(account.cookie)).json()).toMatchObject({
    available: false,
    enabled: true,
  });
  await db
    .prepare("INSERT INTO payment_stripe_accounts VALUES (1, ?, 0, 1)")
    .bind(stripeAccountId)
    .run();
  await db
    .prepare("UPDATE payment_subscriptions SET member_until_ms=0 WHERE subscription_id=?")
    .bind(account.contract)
    .run();
  await expectFrame(target);
  const viewerRef = await frameViewerRef(account.cookie);
  await markDeleted(account.id);
  const deleted = await lookup(target);
  expect(deleted.status).toBe(404);
  expect(await deleted.json()).not.toHaveProperty("avatarFrame");
  expect((await post(account, "avatar-frame", { enabled: true, viewerRef })).status).toBe(401);
  expect(await frameSetting(account.id)).toBeNull();
});

test("未ログイン・ゲスト・別 Origin・不正な本文を拒み、ゲストに枠と照合値を返さない", async () => {
  expect((await webRequest(path).response).status).toBe(401);
  expect(
    (await webRequest(path, { method: "POST", headers: { Origin: env.APP_ORIGIN } }).response)
      .status,
  ).toBe(401);
  const guest = await webRequest("/api/account/guest", {
    method: "POST",
    headers: { Origin: env.APP_ORIGIN, "X-Legal-Consent": legalVersion },
    body: JSON.stringify({ name: "金枠のゲスト" }),
  }).response;
  expect(guest.status).toBe(201);
  const cookie = guest.headers.getSetCookie()[0].split(";")[0];
  const user = await guest.json<AccountProfile>();
  expect(await (await view(cookie)).json()).toEqual({ available: false, enabled: false });
  const guestPost = await webRequest(path, {
    method: "POST",
    headers: { Cookie: cookie, Origin: env.APP_ORIGIN },
    body: JSON.stringify({ enabled: true, viewerRef: "previous-session" }),
  }).response;
  expect(guestPost.status).toBe(403);
  await expectFrame({ source: "profile", profileId: user.profileId! });

  const account = await supporter();
  const viewerRef = await frameViewerRef(account.cookie);
  expect(
    (await post(account, "avatar-frame", { enabled: true, viewerRef }, env, "https://example.test"))
      .status,
  ).toBe(403);
  for (const input of [
    {},
    { enabled: true },
    { enabled: 0, viewerRef },
    { enabled: true, viewerRef: 0 },
    { enabled: true, viewerRef, extra: true },
  ]) {
    expect((await post(account, "avatar-frame", input)).status).toBe(400);
  }
  expect(await frameSetting(account.id)).toBeNull();
});

test("資格なし・初回設定前・プロバイダー連携なしを拒み、書き込み停止中は503を返す", async () => {
  const noMembership = await registered();
  expect((await setFrame(noMembership, false)).status).toBe(403);
  const account = await supporter();
  await db.prepare("UPDATE user SET profileCompleted=0 WHERE id=?").bind(account.id).run();
  expect((await setFrame(account, false)).status).toBe(403);
  await db.prepare("UPDATE user SET profileCompleted=1 WHERE id=?").bind(account.id).run();
  await db.prepare("DELETE FROM account WHERE userId=?").bind(account.id).run();
  expect((await setFrame(account, false)).status).toBe(403);
  await db
    .prepare(`INSERT INTO account (id,accountId,providerId,userId,createdAt,updatedAt)
    VALUES (?,?,'discord',?,0,0)`)
    .bind(crypto.randomUUID(), account.id, account.id)
    .run();
  await db.prepare("UPDATE oauth_write_boundary SET phase='preparing' WHERE id=1").run();
  expect((await setFrame(account, false)).status).toBe(503);
  expect(await frameSetting(account.id)).toBeNull();
});

function withPrepare(
  prepare: (query: string) => D1PreparedStatement,
  beforeBatch?: () => Promise<void>,
): Env {
  const proxy = new Proxy(db, {
    get(target, key) {
      if (key === "prepare") return prepare;
      if (key === "batch" && beforeBatch)
        return async (statements: D1PreparedStatement[]) => {
          await beforeBatch();
          return target.batch(statements);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { ...env, APP_DB: proxy };
}

test("資格の取得失敗を本人には503、公開には枠を省いて200とし、内部値を記録しない", async () => {
  const account = await supporter();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const failing = withPrepare((query) => {
    if (
      query.includes("LEFT JOIN payment_subscriptions") ||
      query.includes("LEFT JOIN supporter_avatar_frames")
    )
      throw new Error(account.id);
    return db.prepare(query);
  });
  await expectFrame(
    { source: "profile", profileId: await profileIdFor(account.id) },
    undefined,
    failing,
  );
  for (const response of [
    await view(account.cookie, failing),
    await setFrame(account, true, failing),
  ]) {
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ message: expect.any(String) });
  }
  expect(log).toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain(account.id);
});

test("公開照合の直前に退会が受理されても、消えたオフ設定を既定のオンとして扱わない", async () => {
  const account = await supporter();
  expect((await setFrame(account, false)).status).toBe(200);
  let readingFrames = false;
  const retiring = withPrepare(
    (query) => {
      if (query.includes("LEFT JOIN supporter_avatar_frames")) readingFrames = true;
      return db.prepare(query);
    },
    async () => {
      if (!readingFrames) return;
      readingFrames = false;
      await markDeleted(account.id);
      await db.batch(
        queueDeletionStatements(db, {
          accountId: account.id,
          batchReceipt: `receipt-${account.id}`,
        }),
      );
    },
  );
  await expectFrame(
    { source: "profile", profileId: await profileIdFor(account.id) },
    undefined,
    retiring,
  );
  expect(await frameSetting(account.id)).toBeNull();
});

test.each(["withdrawal", "expired session", "guest merge", "expired membership"] as const)(
  "%s が資格判定後に始まると、本人の POST でも設定を作成できない",
  async (reason) => {
    const account = await supporter();
    const fenced = withPrepare((query) => {
      const statement = db.prepare(query);
      if (!query.startsWith("INSERT INTO supporter_avatar_frames")) return statement;
      return {
        bind: (...params: unknown[]) => ({
          run: async () => {
            if (reason === "withdrawal") await markDeleted(account.id);
            if (reason === "expired session") {
              await db
                .prepare("UPDATE session SET expiresAt=0 WHERE token=?")
                .bind(account.token)
                .run();
            }
            if (reason === "guest merge") await startGuestMerge(account);
            if (reason === "expired membership") {
              await db
                .prepare(
                  "UPDATE payment_subscriptions SET member_until_ms=0 WHERE subscription_id=?",
                )
                .bind(account.contract)
                .run();
            }
            return statement.bind(...params).run();
          },
        }),
      } as unknown as D1PreparedStatement;
    });
    expect((await setFrame(account, false, fenced)).status).toBe(403);
    expect(await frameSetting(account.id)).toBeNull();
  },
);

async function startGuestMerge(account: Awaited<ReturnType<typeof registered>>) {
  const guest = await accountFixture(true, undefined, db);
  const sessionId = await db
    .prepare("SELECT id FROM session WHERE token=?")
    .bind(account.token)
    .first<string>("id");
  const token = crypto.randomUUID();
  const expiry = Date.now() + 60_000;
  await db.batch([
    db.prepare("UPDATE user SET isAnonymous=1 WHERE id=?").bind(guest.id),
    db
      .prepare("INSERT INTO guest_sessions(token_hash,account_id,expires_at_ms) VALUES(?,?,?)")
      .bind(token, guest.id, expiry),
    db
      .prepare(`INSERT INTO guest_oauth_flows
      (state,guest_id,guest_token_hash,provider,started_at_ms,expires_at_ms,target_id,target_session_id,is_new_target)
      VALUES(?,?,?,'google',0,?,?,?,0)`)
      .bind(crypto.randomUUID(), guest.id, token, expiry, account.id, sessionId),
  ]);
}

test("退会受付の batch で受理された本人の設定だけ削除する", async () => {
  const account = await supporter();
  expect((await setFrame(account, false)).status).toBe(200);
  const deleteFrame = (batchReceipt: string) =>
    db.batch(queueDeletionStatements(db, { accountId: account.id, batchReceipt }));
  await markDeleted(account.id);
  await deleteFrame("unaccepted");
  expect(await frameSetting(account.id)).toEqual({ enabled: 0 });
  await deleteFrame(`receipt-${account.id}`);
  expect(await frameSetting(account.id)).toBeNull();
});
