import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";
import { afterEach, beforeAll, expect, test } from "vitest";
import { gameIds } from "@tetraboard/protocol/games";
import { tournamentListSchema, tournamentDetailSchema } from "@tetraboard/protocol";
import worker from "../src/worker";
import { publicTournamentList } from "../src/adapters/tournament/store";
import {
  playerTournamentWinsCountSql,
  playerTournamentWinsHistorySql,
} from "../src/adapters/tournament/playerTournamentWinsSql";
import { requestDeletion } from "../src/flows/accountPurge/requestDeletion";
import { deleteAccountData, purgeTournaments } from "../src/flows/accountPurge/deletionCleanup";
import { accountFixture, origin } from "./accountFixtures";
import { pendingMerge, withWinRead } from "./tournamentWinFixtures";

const db = (env as typeof env & { TOURNAMENT_PRIVACY_TEST_DB: D1Database })
  .TOURNAMENT_PRIVACY_TEST_DB;
const keys = new Set<string>();
const accounts = new Set<string>();
beforeAll(async () => {
  await applyD1Migrations(
    db,
    (env as typeof env & { TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] })
      .TEST_MIGRATIONS,
  );
});
afterEach(async () => {
  for (const key of keys)
    await db.batch([
      db.prepare("DELETE FROM tournament_scores WHERE tournament_key=?").bind(key),
      db.prepare("DELETE FROM tournament_entries WHERE tournament_key=?").bind(key),
      db.prepare("DELETE FROM tournaments WHERE key=?").bind(key),
    ]);
  for (const id of accounts)
    await db.batch([
      db.prepare("DELETE FROM deletion_rooms WHERE account_id=?").bind(id),
      db.prepare("DELETE FROM deletion_images WHERE account_id=?").bind(id),
      db.prepare("DELETE FROM deleted_accounts WHERE id=?").bind(id),
      db.prepare("DELETE FROM guest_oauth_flows WHERE guest_id=? OR target_id=?").bind(id, id),
      db.prepare("DELETE FROM guest_sessions WHERE account_id=?").bind(id),
      db.prepare("DELETE FROM guest_account_merges WHERE guest_id=? OR account_id=?").bind(id, id),
      db.prepare("DELETE FROM session WHERE userId=?").bind(id),
      db.prepare("DELETE FROM account WHERE userId=?").bind(id),
      db.prepare("DELETE FROM legal_consents WHERE account_id=?").bind(id),
      db.prepare("DELETE FROM user WHERE id=?").bind(id),
    ]);
  keys.clear();
  accounts.clear();
});
async function tournament(id: number | null, startsAtMs: number, finished = false) {
  const key = crypto.randomUUID();
  keys.add(key);
  await db
    .prepare(
      "INSERT INTO tournaments(key,public_id,name,starts_at_ms,ends_at_ms,published,finalized_at_ms,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      key,
      id,
      `大会${id ?? "下書き"}`,
      startsAtMs,
      startsAtMs + 1000,
      id === null ? 0 : 1,
      finished ? startsAtMs + 2000 : null,
      startsAtMs,
      startsAtMs,
    )
    .run();
  return key;
}
async function player(name: string, guest = false) {
  const user = await accountFixture(true, crypto.randomUUID(), db);
  accounts.add(user.id);
  const avatar = crypto.randomUUID();
  const profileId = crypto.randomUUID();
  await db
    .prepare("UPDATE user SET name=?,avatarKey=?,isAnonymous=?,publicProfileId=? WHERE id=?")
    .bind(name, `avatars/${avatar}.webp`, guest ? 1 : 0, profileId, user.id)
    .run();
  return { ...user, name, avatar, profileId };
}
async function score(key: string, accountId: string, rank: number, games = 1) {
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        "INSERT INTO tournament_entries(id,tournament_key,account_id,entered_at_ms) VALUES(?,?,?,?)",
      )
      .bind(id, key, accountId, Date.now()),
    db
      .prepare(
        "INSERT INTO tournament_scores(entry_id,tournament_key,games,final_rank) VALUES(?,?,?,?)",
      )
      .bind(id, key, games, rank),
  ]);
  return id;
}
const request = (query = "") =>
  worker.fetch(
    new Request(`${origin}/api/tournaments${query}`),
    { ...env, APP_DB: db },
    {} as ExecutionContext,
  );
const wins = (profileId: string, query = "", database = db) =>
  worker.fetch(
    new Request(`${origin}/api/players/${profileId}/tournament-wins${query}`),
    { ...env, APP_DB: database },
    {} as ExecutionContext,
  );

async function winData(profileId: string, query = "", database = db) {
  const response = await wins(profileId, query, database);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return response.json();
}

async function winError(response: Promise<Response>, status: number) {
  const actual = await response;
  expect(actual.status).toBe(status);
  expect(actual.headers.get("Cache-Control")).toBe("no-store");
  expect(await actual.json()).toEqual({ message: expect.any(String) });
}

async function list(query = "") {
  const response = await request(query);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return tournamentListSchema.parse(await response.json());
}

test("公開大会一覧は過去を含め開始日時・番号の降順で20件ずつ返し、新規公開後も重複しない", async () => {
  const start = Date.now() - 100000;
  for (let id = 1; id <= 25; id++) await tournament(id, start + Math.floor(id / 2) * 1000, true);
  await tournament(null, start + 1000000);
  const first = await list("?game=all");
  expect(first.tournaments.map((item) => item.id)).toEqual(
    Array.from({ length: 20 }, (_, index) => 25 - index),
  );
  expect(
    first.tournaments.every((item) => item.game === "four-shogi" && item.status === "finished"),
  ).toBe(true);
  expect(first.tournaments.every((item) => item.entryCount === 0)).toBe(true);
  expect(first.nextCursor).not.toBeNull();
  await tournament(26, start + 1000000);
  const second = await list(`?game=four-shogi&cursor=${first.nextCursor}`);
  expect(second.tournaments.map((item) => item.id)).toEqual([5, 4, 3, 2, 1]);
  expect(second.nextCursor).toBeNull();
  expect(new Set([...first.tournaments, ...second.tournaments].map((item) => item.id)).size).toBe(
    25,
  );
  expect((await list()).tournaments[0]!.id).toBe(26);
  for (const game of gameIds.filter((game) => game !== "four-shogi"))
    expect((await list(`?game=${game}`)).tournaments).toEqual([]);
  for (const query of [
    "?game=unknown",
    "?cursor=bad",
    "?cursor=1:0",
    "?cursor=9007199254740992:1",
    "?cursor=1:9007199254740992",
    "?private=1",
  ])
    expect((await request(query)).status).toBe(400);
});

test("優勝者は確定した1位の全員だけを返し、未確定と0局の大会へ優勝者を作らない", async () => {
  const now = Date.now(),
    finished = await tournament(1, now - 10000, true);
  const tied = [await player("優勝者A"), await player("優勝者B", true)];
  const runner = await player("準優勝者");
  for (const champion of tied) await score(finished, champion.id, 1);
  await score(finished, runner.id, 3);
  const active = await tournament(2, now - 500);
  await score(active, runner.id, 1);
  const settling = await tournament(3, now - 5000);
  await score(settling, runner.id, 1);
  const noContest = await tournament(4, now - 20000, true);
  await score(noContest, runner.id, 1, 0);
  const upcoming = await tournament(5, now + 10000);
  await score(upcoming, runner.id, 1);
  const draft = await tournament(null, now - 21000, true);
  await score(draft, runner.id, 1);
  const inactive = await tournament(6, now - 22000, true);
  const winDeleted = await score(inactive, runner.id, 1);
  await db.prepare("UPDATE tournament_entries SET deleted=1 WHERE id=?").bind(winDeleted).run();
  const mismatched = await tournament(7, now - 24000, true);
  const wrongScore = await score(mismatched, runner.id, 1);
  await db
    .prepare("UPDATE tournament_scores SET tournament_key=? WHERE entry_id=?")
    .bind(draft, wrongScore)
    .run();
  await db
    .prepare("UPDATE tournament_scores SET first=1 WHERE tournament_key=? AND final_rank=3")
    .bind(finished)
    .run();
  const result = await list();
  const winners = result.tournaments.find((item) => item.id === 1)!.winners;
  for (const champion of tied) {
    expect(await winData(champion.profileId)).toEqual({ profileId: champion.profileId, count: 1 });
    expect(await winData(champion.profileId, "?view=history")).toEqual({
      profileId: champion.profileId,
      items: [{ id: 1, name: "大会1", startsAtMs: now - 10000 }],
      nextCursor: null,
    });
  }
  expect(await winData(runner.profileId)).toEqual({ profileId: runner.profileId, count: 0 });
  expect(await winData(runner.profileId, "?view=history")).toEqual({
    profileId: runner.profileId,
    items: [],
    nextCursor: null,
  });
  expect(winners.map((winner) => winner.name).sort()).toEqual(["優勝者A", "優勝者B"]);
  for (const champion of tied)
    expect(winners.find((winner) => winner.name === champion.name)).toMatchObject({
      avatarUrl: `/api/avatars/${champion.avatar}`,
    });
  expect(winners.find((winner) => winner.name === "優勝者B")?.isGuest).toBe(true);
  for (const id of [2, 3, 4, 5])
    expect(result.tournaments.find((item) => item.id === id)!.winners).toEqual([]);
  const serialized = JSON.stringify(result);
  for (const secret of [
    finished,
    active,
    settling,
    noContest,
    upcoming,
    ...tied.flatMap((champion) => [champion.id, champion.username, champion.token]),
  ])
    expect(serialized).not.toContain(secret);
});

test("確定優勝者のプロフィール変更は反映し、退会受付直後と削除後も旧名・画像を出さず順位を繰り上げない", async () => {
  const key = await tournament(1, Date.now() - 10000, true);
  const champion = await player("旧優勝名"),
    other = await player("同率優勝者"),
    runner = await player("次順位");
  await score(key, champion.id, 1);
  await score(key, other.id, 1);
  await score(key, runner.id, 3);
  const updatedAvatar = crypto.randomUUID();
  await db
    .prepare("UPDATE user SET name='新優勝名',avatarKey=? WHERE id=?")
    .bind(`avatars/${updatedAvatar}.webp`, champion.id)
    .run();
  expect((await list()).tournaments[0]!.winners).toContainEqual({
    name: "新優勝名",
    avatarUrl: `/api/avatars/${updatedAvatar}`,
  });
  expect(await winData(champion.profileId)).toEqual({ profileId: champion.profileId, count: 1 });
  const duringDeletion = withWinRead(db, playerTournamentWinsCountSql, async () => {
    expect(await requestDeletion({ ...env, APP_DB: db }, champion.id, crypto.randomUUID())).toBe(
      true,
    );
  });
  await winError(wins(champion.profileId, "", duringDeletion), 404);
  for (const detached of [false, true]) {
    if (detached) {
      const appEnv = { ...env, APP_DB: db };
      await purgeTournaments(appEnv, champion.id);
      await deleteAccountData(appEnv, champion.id);
    }
    await winError(wins(champion.profileId), 404);
    await winError(wins(champion.profileId, "?view=history"), 404);
    expect(await winData(other.profileId)).toEqual({ profileId: other.profileId, count: 1 });
    expect(await winData(runner.profileId)).toEqual({ profileId: runner.profileId, count: 0 });
    const result = await list();
    expect(result.tournaments[0]!.winners).toContainEqual({
      name: "退会したプレイヤー",
      avatarUrl: null,
    });
    expect(result.tournaments[0]!.winners).toContainEqual({
      name: other.name,
      avatarUrl: `/api/avatars/${other.avatar}`,
    });
    expect(result.tournaments[0]!.winners).toHaveLength(2);
    expect(result.tournaments[0]!.entryCount).toBe(2);
    for (const secret of [
      champion.name,
      "新優勝名",
      champion.username,
      champion.avatar,
      updatedAvatar,
      champion.id,
      runner.name,
    ])
      expect(JSON.stringify(result)).not.toContain(secret);
  }
});

test("統合済みゲストの旧UUIDから統合先の正規UUIDと優勝歴を返す", async () => {
  const startsAtMs = Date.now() - 10000;
  const key = await tournament(1, startsAtMs, true);
  const guest = await player("統合前のゲスト", true),
    target = await player("統合先の名前");
  const entry = await score(key, guest.id, 1);
  const merge = await pendingMerge({ ...env, APP_DB: db }, guest, target.id);
  expect(await winData(guest.profileId)).toEqual({ profileId: guest.profileId, count: 1 });
  expect(await winData(target.profileId)).toEqual({ profileId: target.profileId, count: 0 });
  await merge();
  const storedGuest = await db
    .prepare("SELECT publicProfileId FROM user WHERE id=?")
    .bind(guest.id)
    .first();
  expect(storedGuest).toEqual({ publicProfileId: guest.profileId });
  const count = { profileId: target.profileId, count: 1 };
  expect(await winData(guest.profileId)).toEqual(count);
  expect(await winData(target.profileId)).toEqual(count);
  expect(await winData(guest.profileId, "?view=history")).toEqual({
    profileId: target.profileId,
    items: [{ id: 1, name: "大会1", startsAtMs }],
    nextCursor: null,
  });
  const result = await list();
  expect(result.tournaments[0]!.winners).toEqual([
    { name: target.name, avatarUrl: `/api/avatars/${target.avatar}` },
  ]);
  expect(JSON.stringify(result)).not.toContain(guest.name);
  expect(
    await db
      .prepare("SELECT final_rank FROM tournament_scores WHERE entry_id=?")
      .bind(entry)
      .first(),
  ).toEqual({ final_rank: 1 });
  expect(await requestDeletion({ ...env, APP_DB: db }, target.id, crypto.randomUUID())).toBe(true);
  await winError(wins(guest.profileId), 404);
  await winError(wins(guest.profileId, "?view=history"), 404);
});

test.each(["", "?view=history"])(
  "照会中の統合で解決先が変わると旧ゲストの優勝歴を返さない %s",
  async (query) => {
    const key = await tournament(1, Date.now() - 10000, true);
    const guest = await player("統合するゲスト", true);
    const target = await player("統合先");
    await score(key, guest.id, 1);
    const merge = await pendingMerge({ ...env, APP_DB: db }, guest, target.id);
    const sql = query ? playerTournamentWinsHistorySql(false) : playerTournamentWinsCountSql;
    await winError(wins(guest.profileId, query, withWinRead(db, sql, merge)), 404);
    expect(await winData(guest.profileId)).toEqual({ profileId: target.profileId, count: 1 });
  },
);

test.each([true, false])(
  "旧UUIDの照会中に解決結果が変わると404を返す（正規UUID変更: %s）",
  async (changeCanonical) => {
    const key = await tournament(1, Date.now() - 10000, true);
    const guest = await player("旧UUIDのゲスト", true);
    const target = await player("統合後の登録者");
    await score(key, guest.id, 1);
    const merge = await pendingMerge({ ...env, APP_DB: db }, guest, target.id);
    await merge();
    const newProfileId = crypto.randomUUID();
    const duringRead = withWinRead(db, playerTournamentWinsCountSql, async () => {
      await db
        .prepare("UPDATE user SET publicProfileId=? WHERE id=?")
        .bind(changeCanonical ? newProfileId : null, changeCanonical ? target.id : guest.id)
        .run();
    });
    await winError(wins(guest.profileId, "", duringRead), 404);
    const profileId = changeCanonical ? newProfileId : target.profileId;
    expect(await winData(profileId)).toEqual({ profileId, count: 1 });
  },
);

test("同じ大会の統合競合では、それぞれの大会優勝歴を保持する", async () => {
  const key = await tournament(1, Date.now() - 10000, true);
  const guest = await player("元のゲスト", true);
  const target = await player("既存の登録者");
  await score(key, guest.id, 1);
  await score(key, target.id, 2);

  const merge = await pendingMerge({ ...env, APP_DB: db }, guest, target.id);
  await expect(merge()).rejects.toThrow();
  expect(await winData(guest.profileId)).toEqual({ profileId: guest.profileId, count: 1 });
  expect(await winData(target.profileId)).toEqual({ profileId: target.profileId, count: 0 });
});

test("大会優勝回数を通算し、改称した過去大会を公開番号の降順で20件ずつ返す", async () => {
  const start = Date.UTC(2024, 0, 1);
  const champion = await player("同じ名前");
  const other = await player("同じ名前");
  for (let id = 1; id <= 21; id++) {
    const key = await tournament(id, start + id * 2000, true);
    if (id === 1)
      await db
        .prepare(
          "UPDATE tournaments SET game='four-reversi',rule_version=2,settings_json=?,name='改称後の大会' WHERE key=?",
        )
        .bind(
          '{"game":"four-reversi","mode":"singles","timeControl":{"mainTimeMs":0,"byoyomiMs":30000}}',
          key,
        )
        .run();
    await score(key, champion.id, 1);
  }
  const profileId = champion.profileId;
  const reads: string[] = [];
  const measured = {
    prepare(sql: string) {
      if (sql.includes("FROM tournament_entries")) reads.push(sql);
      return db.prepare(sql);
    },
  } as D1Database;
  expect(await winData(other.profileId)).toEqual({ profileId: other.profileId, count: 0 });
  expect(await winData(profileId, "", measured)).toEqual({ profileId, count: 21 });
  const items = Array.from({ length: 20 }, (_, index) => {
    const id = 21 - index;
    return { id, name: `大会${id}`, startsAtMs: start + id * 2000 };
  });
  expect(await winData(profileId, "?view=history", measured)).toEqual({
    profileId,
    items,
    nextCursor: 2,
  });
  expect(await winData(profileId, "?view=history&cursor=2", measured)).toEqual({
    profileId,
    items: [{ id: 1, name: "改称後の大会", startsAtMs: start + 2000 }],
    nextCursor: null,
  });
  expect(reads).toEqual([
    playerTournamentWinsCountSql,
    playerTournamentWinsHistorySql(false),
    playerTournamentWinsHistorySql(true),
  ]);
});

test("優勝歴APIは無効な照会・内部ID・非公開プロフィール・D1障害を区別する", async () => {
  const { profileId, id } = await player("公開プロフィール");
  for (const query of [
    "?view=count",
    "?cursor=2",
    "?view=history&cursor=",
    "?view=history&cursor=0",
    "?view=history&cursor=2e1",
    "?view=history&cursor=9007199254740992",
    "?view=history&view=history",
    "?view=history&cursor=2&cursor=3",
    "?game=four-shogi",
  ])
    await winError(wins(profileId, query), 400);
  await winError(wins("bad-profile-id"), 400);
  await winError(wins(id), 404);
  await winError(wins(crypto.randomUUID()), 404);
  const broken = withWinRead(db, playerTournamentWinsCountSql, async () => {
    throw new Error("D1 unavailable");
  });
  await winError(wins(profileId, "", broken), 503);
  await db.prepare("UPDATE user SET profileCompleted=0 WHERE id=?").bind(id).run();
  await winError(wins(profileId), 404);
});

test("優勝者は表示する20大会分を一括取得し、一覧の大会数でD1往復を増やさない", async () => {
  const now = Date.now();
  for (let id = 1; id <= 25; id++) await tournament(id, now - id * 10000, true);
  let queries = 0;
  const counted = {
    prepare(query: string) {
      queries++;
      return db.prepare(query);
    },
  } as D1Database;
  const result = await publicTournamentList(counted, "all", undefined, now);
  expect(result.tournaments).toHaveLength(20);
  expect(queries).toBe(2);
});

test("開催前の実エントリー人数は0件・複数件と削除済み除外を扱い、既存詳細と一致する", async () => {
  const key = await tournament(1, Date.now() + 60000);
  expect((await list()).tournaments[0]).toMatchObject({ status: "upcoming", entryCount: 0 });
  const users = [await player("登録者"), await player("ゲスト", true), await player("削除済み")];
  await db.batch(
    users.map((user, index) =>
      db
        .prepare(
          "INSERT INTO tournament_entries(id,tournament_key,account_id,entered_at_ms,deleted) VALUES(?,?,?,?,?)",
        )
        .bind(crypto.randomUUID(), key, user.id, Date.now(), index === 2 ? 1 : 0),
    ),
  );
  expect((await list()).tournaments[0]).toMatchObject({
    status: "upcoming",
    entryCount: 2,
    winners: [],
  });
  const response = await worker.fetch(
    new Request(`${origin}/api/tournaments/1`),
    { ...env, APP_DB: db },
    {} as ExecutionContext,
  );
  expect(response.status).toBe(200);
  const detail = tournamentDetailSchema.parse(await response.json());
  expect(detail.tournament.entryCount).toBe(2);
});
