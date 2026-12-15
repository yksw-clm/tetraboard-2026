import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { sql } from "drizzle-orm";
import { getTableConfig, SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { roomParticipantScrubSql } from "../src/adapters/room/indexScrub";
import * as schema from "../src/db/schema";
import { inspectTable, tableNames } from "./schemaInspection";

const migrated = new Database(":memory:");
const defined = new Database(":memory:");
afterAll(() => {
  migrated.close();
  defined.close();
});

const migrations = new URL("../migrations/", import.meta.url);
const migrationFiles = readdirSync(migrations)
  .filter((file) => file.endsWith(".sql"))
  .sort();
const migrationSql = (file: string) => readFileSync(new URL(file, migrations), "utf8");
function applyMigrations(db: Database) {
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of migrationFiles) db.exec(migrationSql(file));
}
applyMigrations(migrated);

const current = await generateSQLiteDrizzleJson(schema);
const empty = await generateSQLiteDrizzleJson({});
const definition = await generateSQLiteMigration(empty, current);
const tableConfigs = Object.values(schema).map(getTableConfig);
const dialect = new SQLiteSyncDialect();
// drizzle-kit 0.31 は索引の式に含まれるカンマでも列を分割するため、該当する索引は Drizzle の列定義から組み立てます。
for (const table of tableConfigs) {
  for (const { config: index } of table.indexes) {
    const columns = index.columns.map(
      (column) => dialect.sqlToQuery(sql`${column}`, "indexes").sql,
    );
    if (!columns.some((column) => column.includes(","))) continue;
    const prefix = `CREATE ${index.unique ? "UNIQUE " : ""}INDEX \`${index.name}\` ON \`${table.name}\``;
    const position = definition.findIndex((statement) => statement.startsWith(prefix + " ("));
    expect(position).toBeGreaterThanOrEqual(0);
    const where = index.where ? ` WHERE ${dialect.sqlToQuery(index.where).sql}` : "";
    definition[position] = `${prefix} (${columns.join(", ")})${where};`;
  }
}
for (const statement of definition) defined.exec(statement);

// KitはUNIQUE制約を一意索引として出力するため、SQLiteの自動名と対応づけます。
const uniqueNames = new Set(
  tableConfigs
    .flatMap(({ uniqueConstraints }) => uniqueConstraints.map((constraint) => constraint.getName()))
    .filter((name) => name !== undefined),
);

test("全 migration の 113 テーブルを適用します", () => {
  const tables = tableNames(migrated);
  expect(tables).toHaveLength(113);
  expect(tables).toEqual(
    expect.arrayContaining([
      "account_game_favorites",
      "daily_puzzles",
      "daily_puzzle_results",
      "payment_badge_history",
      "payment_badge_periods",
      "payment_badge_rollout",
      "supporter_badge_visibility",
    ]),
  );
  expect(tableNames(defined)).toEqual(tables);
});

test("デイリーパズルの結果はアカウントの削除時に外部キーで削除される", () => {
  const db = new Database(":memory:");
  try {
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("CREATE TABLE user (id TEXT PRIMARY KEY)");
    db.exec(migrationSql("0083_daily_puzzles.sql"));
    db.exec("INSERT INTO user (id) VALUES ('owner'), ('other')");
    db.exec(`INSERT INTO daily_puzzle_results VALUES
      ('owner',1,'shogi','cleared',1,1), ('other',1,'shogi','gave_up',1,1)`);
    expect(() =>
      db.exec(`INSERT INTO daily_puzzle_results VALUES
      ('missing',1,'shogi','cleared',1,1)`),
    ).toThrow();
    db.exec("DELETE FROM user WHERE id='owner'");
    expect(db.query("SELECT account_id FROM daily_puzzle_results").all()).toEqual([
      { account_id: "other" },
    ]);
  } finally {
    db.close();
  }
});

test("掲示板の投稿受付は migration の適用直後に停止しています", () => {
  expect(migrated.query("SELECT id,accepting FROM board_settings").all()).toEqual([
    { id: 1, accepting: 0 },
  ]);
});

test("掲示板の通報は投稿から独立し、同じ通報者と対象の証拠を複数保存できます", () => {
  const db = new Database(":memory:");
  try {
    applyMigrations(db);
    const insert = db.query(
      `INSERT INTO board_reports(id,post_id,game_id,author_name,body,posted_at_ms,reason,reporter_account_id,reported_at_ms)
       VALUES(?,'missing-post','reversi','投稿者','本文',1,?,?,2)`,
    );
    insert.run("report", "abuse", "reporter");
    expect(db.query("SELECT status,moderator_deleted_at_ms FROM board_reports").get()).toEqual({
      status: "open",
      moderator_deleted_at_ms: null,
    });
    insert.run("duplicate", "spam", "reporter");
    expect(() => insert.run("wrong-reason", "unknown", null)).toThrow("board_reports_reason");
    expect(() => db.exec("UPDATE board_reports SET status='unknown'")).toThrow(
      "board_reports_status",
    );
    insert.run("anonymous", "spam", null);
    expect(db.query("SELECT id FROM board_reports").all()).toHaveLength(3);
  } finally {
    db.close();
  }
});

test("掲示板の再送情報は退会済みの行だけ省略でき、空でない識別子はアカウント内で一意です", () => {
  const db = new Database(":memory:");
  try {
    applyMigrations(db);
    const insert = db.query(
      "INSERT INTO board_posts(id,game_id,account_id,body,posted_at_ms,deleted_at_ms,deletion_reason,request_id,body_hash) VALUES(?,'reversi','account',?,0,?,?,?,?)",
    );
    for (const reason of [null, "author", "moderator"]) {
      const body = reason === null ? "投稿" : null;
      const deletedAt = reason === null ? null : 1;
      expect(() => insert.run("missing-request", body, deletedAt, reason, null, "hash")).toThrow(
        "board_posts_replay",
      );
      expect(() => insert.run("missing-hash", body, deletedAt, reason, "request", null)).toThrow(
        "board_posts_replay",
      );
    }
    insert.run("withdrawn-1", null, 1, "withdrawn", null, null);
    insert.run("withdrawn-2", null, 1, "withdrawn", null, null);
    insert.run("post-1", "投稿", null, null, "request", "hash");
    expect(() => insert.run("post-2", "再送", null, null, "request", "hash")).toThrow(
      "UNIQUE constraint failed",
    );
  } finally {
    db.close();
  }
});

test("初期のお知らせの公開日を全 migration 適用後も保持します", () => {
  expect(
    migrated.query("SELECT published_on FROM announcements WHERE id='feedback'").get(),
  ).toEqual({ published_on: "2026-10-04" });
});

test("日付だけ更新された記事を移行し、掲載先と既存の通知を保持します", () => {
  const db = new Database(":memory:");
  try {
    applyMigrations(db);
    db.exec(`
      INSERT INTO announcement_lobby_targets VALUES ('feedback', 'four-reversi'), ('feedback', 'four-shogi');
    `);
    const events = db.query("SELECT * FROM notification_events WHERE source_id = 'feedback'").all();
    expect(events).toHaveLength(1);
    db.exec(
      "UPDATE announcements SET published_on = '2026-11-19', version = 2 WHERE id = 'feedback'",
    );

    expect(
      db
        .query("SELECT published_on, published, version FROM announcements WHERE id = 'feedback'")
        .get(),
    ).toEqual({ published_on: "2026-11-19", published: 1, version: 2 });
    const targets = db.query(
      "SELECT game FROM announcement_lobby_targets WHERE announcement_id = 'feedback' ORDER BY game",
    );
    expect(targets.all()).toEqual([{ game: "four-reversi" }, { game: "four-shogi" }]);
    expect(
      db.query("SELECT * FROM notification_events WHERE source_id = 'feedback'").all(),
    ).toEqual(events);
    expect(db.query("PRAGMA foreign_key_check(announcement_lobby_targets)").all()).toEqual([]);

    db.exec("DELETE FROM announcements WHERE id = 'feedback'");
    expect(targets.all()).toEqual([]);
  } finally {
    db.close();
  }
});

test("0057 はお知らせの date を削除し、残りの列とロビー掲載先を保持します", () => {
  const db = new Database(":memory:");
  try {
    applyMigrations(db);
    db.exec(`
      UPDATE announcements SET version = 2, published_on = '2026-11-19' WHERE id = 'feedback';
      INSERT INTO announcements (id, title, body, kind, published, created_at_ms, updated_at_ms, version, published_on)
      VALUES ('draft', '下書き', '本文', 'tournament', 0, 100, 200, 3, '2026-11-20');
      INSERT INTO announcement_lobby_targets (announcement_id, game)
      VALUES ('feedback', 'four-reversi'), ('feedback', 'four-shogi'), ('draft', 'four-shogi');
    `);
    const announcementsBefore = db
      .query(
        "SELECT id, title, body, kind, published, created_at_ms, updated_at_ms, version, published_on FROM announcements ORDER BY id",
      )
      .all();
    const lobbyTargetsSql =
      "SELECT * FROM announcement_lobby_targets ORDER BY announcement_id, game";
    const lobbyTargetsBefore = db.query(lobbyTargetsSql).all();
    expect(announcementsBefore).toHaveLength(2);
    expect(lobbyTargetsBefore).toHaveLength(3);

    expect(db.query("SELECT * FROM announcements ORDER BY id").all()).toEqual(announcementsBefore);
    expect(db.query("PRAGMA table_info(announcements)").all()).not.toContainEqual(
      expect.objectContaining({ name: "date" }),
    );
    expect(db.query(lobbyTargetsSql).all()).toEqual(lobbyTargetsBefore);
    expect(db.query("PRAGMA foreign_key_check(announcement_lobby_targets)").all()).toEqual([]);
    db.exec("DELETE FROM announcements WHERE id = 'feedback'");
    expect(db.query(lobbyTargetsSql).all()).toEqual([
      { announcement_id: "draft", game: "four-shogi" },
    ]);
  } finally {
    db.close();
  }
});

test("閉鎖・観測時刻は NULL を許容し、閉鎖行だけに期限走査用の索引を持つ", () => {
  const columns = migrated
    .query<{ name: string; notnull: number; dflt_value: null }, []>("PRAGMA table_info(room_index)")
    .all();
  for (const name of ["closed_at_ms", "closed_observed_at_ms"])
    expect(columns.find((column) => column.name === name)).toMatchObject({
      notnull: 0,
      dflt_value: null,
    });
  expect(migrated.query("PRAGMA index_list(room_index)").all()).toContainEqual(
    expect.objectContaining({ name: "room_index_closed_retention", partial: 1 }),
  );
});

test.each([
  "tournament_score_apply",
  "matchmaking_room_fence",
  "tournament_room_fence",
  "matchmaking_wait_fence",
  "matchmaking_tournament_fence",
  "tournament_wait_fence",
  "guest_merge_fence",
  "matchmaking_guest_merge_fence",
  "guest_promotion_fence",
  "matchmaking_login_transition_fence",
  "guest_room_link_commit_fence",
  "guest_merged_seat_fence",
  "guest_merged_wait_fence",
  "guest_merged_entry_fence",
  "registration_deleted_account_insert",
  "registration_deleted_account_update",
  "guest_merged_match_insert",
  "guest_merged_upload_insert",
  "guest_merged_history_insert",
  "lobby_chat_accept",
  "notification_announcement_insert",
  "notification_announcement_publish",
  "notification_badge",
  "notification_privacy_insert",
  "notification_privacy_update",
  "notification_reads_privacy",
  "notification_state_privacy",
  "privacy_challenge_limit",
  "privacy_fence_account_badge_awards",
  "privacy_fence_account_badge_notifications",
  "privacy_fence_account_match_history",
  "privacy_fence_account_room_seats",
  "privacy_fence_feedback",
  "privacy_fence_match_claim_insert",
  "privacy_fence_match_claim_update",
  "privacy_fence_privacy_room_accounts",
  "privacy_fence_room_players",
  "privacy_hide_feedback",
  "privacy_hide_room_index",
  "privacy_hide_room_participants",
  "privacy_pending_images",
  "privacy_retire_match_claims",
  "privacy_scrub_claimed_match_insert",
  "privacy_scrub_claimed_match_update",
  "privacy_scrub_claimed_upload_insert",
  "privacy_scrub_claimed_upload_update",
  "privacy_scrub_existing",
  "privacy_scrub_matches_insert",
  "privacy_scrub_matches_update",
  "privacy_scrub_retired_match_claim",
  "privacy_scrub_room_index_insert",
  "privacy_scrub_room_index_update",
  "privacy_scrub_room_participants_insert",
  "privacy_scrub_room_participants_update",
  "privacy_scrub_shogi_match_uploads_insert",
  "privacy_scrub_shogi_match_uploads_update",
  "tournament_entry_deleted_fence",
])("アプリへ移したトリガー %s は残りません", (name) => {
  expect(
    migrated.query("SELECT name FROM sqlite_master WHERE type='trigger' AND name=?").all(name),
  ).toEqual([]);
});

test.each([
  ["privacy_fence_account", "account"],
  ["privacy_fence_account_update", "account"],
  ["privacy_fence_session", "session"],
  ["privacy_fence_user_update", "user"],
])("better-auth の退会フェンス %s を残します", (name, table) => {
  expect(
    migrated.query("SELECT tbl_name FROM sqlite_master WHERE type='trigger' AND name=?").get(name),
  ).toEqual({ tbl_name: table });
});

test("参加者の伏せ字はルーム・世代・プレイヤーの索引を使います", () => {
  const { needed } = roomParticipantScrubSql(
    "room_index.room_id",
    "room_index.instance_id",
    "room_index.participants_json",
  );
  const plan = migrated
    .query<{ detail: string }, []>(
      `EXPLAIN QUERY PLAN SELECT room_id FROM room_index WHERE ${needed}`,
    )
    .all()
    .map(({ detail }) => detail);
  expect(plan).toContainEqual(
    expect.stringMatching(
      /\bprivacy_room_players_by_room_player\b \(room_id=\? AND instance_id=\? AND player_id=\?\)/,
    ),
  );
});

for (const table of tableNames(migrated)) {
  test(`${table}: 列・主キー・UNIQUE・索引・外部キー・CHECKが一致します`, () => {
    expect(inspectTable(defined, table, uniqueNames)).toEqual(inspectTable(migrated, table));
  });
}

test("保存したスナップショットから変更なしになります", async () => {
  const meta = new URL("../drizzle/meta/", import.meta.url);
  const journal = JSON.parse(readFileSync(new URL("_journal.json", meta), "utf8"));
  const latest = journal.entries.at(-1);
  const filename = `${String(latest.idx).padStart(4, "0")}_snapshot.json`;
  const baseline = JSON.parse(readFileSync(new URL(filename, meta), "utf8"));
  expect(await generateSQLiteMigration(baseline, current)).toEqual([]);
});

test.each([
  ["INTEGER PRIMARY KEY", true],
  ["INTEGER PRIMARY KEY AUTOINCREMENT", true],
  ["INTEGER", false],
  ["INT PRIMARY KEY", false],
  ["TEXT PRIMARY KEY", false],
  ["INTEGER PRIMARY KEY DESC", false],
] as const)("%s: rowidの別名だけnotnullを正規化します", (declaration, isRowid) => {
  const implicit = new Database(":memory:");
  const explicit = new Database(":memory:");
  try {
    implicit.exec(`CREATE TABLE sample (id ${declaration})`);
    explicit.exec(`CREATE TABLE sample (id ${declaration} NOT NULL)`);
    const implicitColumns = inspectTable(implicit, "sample").columns;
    const explicitColumns = inspectTable(explicit, "sample").columns;
    if (isRowid) expect(implicitColumns).toEqual(explicitColumns);
    else expect(implicitColumns).not.toEqual(explicitColumns);
  } finally {
    implicit.close();
    explicit.close();
  }
});
