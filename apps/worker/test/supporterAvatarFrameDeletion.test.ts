import { env } from "cloudflare:test";
import { expect, test } from "vitest";
import { processDeletions } from "../src/flows/accountPurge/processDeletions";
import { privacyConcurrencyFixture } from "./privacyConcurrencyFixture";

const frame = (db: D1Database, accountId: string) =>
  db
    .prepare("SELECT enabled,updated_at_ms FROM supporter_avatar_frames WHERE account_id=?")
    .bind(accountId)
    .first();
const completion = (db: D1Database, accountId: string) =>
  db
    .prepare("SELECT completed_at_ms FROM deleted_accounts WHERE id=?")
    .bind(accountId)
    .first<{ completed_at_ms: number | null }>();

const frameStatement = (db: D1Database, accountId: string, enabled: 0 | 1) =>
  db.prepare("INSERT INTO supporter_avatar_frames VALUES (?,?,1)").bind(accountId, enabled);
const restoredDeletion = (db: D1Database, accountId: string) =>
  db
    .prepare(`INSERT INTO deleted_accounts (id,requested_at_ms,completed_at_ms,receipt_hash)
    VALUES (?,1,NULL,?)`)
    .bind(accountId, crypto.randomUUID());

test("復元した退会台帳の再適用で本人のオン・オフを消し、ほかの設定を保持する", async () => {
  const { db, accountFixture } = await privacyConcurrencyFixture();
  const off = await accountFixture();
  const on = await accountFixture();
  const other = await accountFixture();
  await db.batch([
    frameStatement(db, off.id, 0),
    frameStatement(db, on.id, 1),
    frameStatement(db, other.id, 0),
    restoredDeletion(db, off.id),
    restoredDeletion(db, on.id),
  ]);

  const bindings = { ...env, APP_DB: db };
  for (const { id } of [off, on]) {
    await processDeletions(bindings, id);
    expect(await frame(db, id)).toBeNull();
    const done = await completion(db, id);
    expect(done).toEqual({ completed_at_ms: expect.any(Number) });
    await processDeletions(bindings, id);
    expect(await frame(db, id)).toBeNull();
    expect(await completion(db, id)).toEqual(done);
  }
  expect(await frame(db, other.id)).toEqual({ enabled: 0, updated_at_ms: 1 });
});

test("金枠の削除 SQL が失敗した退会は未完了に残り、次に削除できれば完了する", async () => {
  const { db, accountFixture } = await privacyConcurrencyFixture();
  const account = await accountFixture();
  await db.batch([frameStatement(db, account.id, 0), restoredDeletion(db, account.id)]);
  const bindings = { ...env, APP_DB: db };

  await db
    .prepare(`CREATE TRIGGER test_avatar_frame_deletion_failure
    BEFORE DELETE ON supporter_avatar_frames BEGIN
      SELECT RAISE(ABORT, 'test avatar frame deletion failure');
    END`)
    .run();
  try {
    await processDeletions(bindings, account.id);
    expect(await completion(db, account.id)).toEqual({ completed_at_ms: null });
    expect(await frame(db, account.id)).toEqual({ enabled: 0, updated_at_ms: 1 });
  } finally {
    await db.prepare("DROP TRIGGER test_avatar_frame_deletion_failure").run();
  }

  await processDeletions(bindings, account.id);
  expect(await frame(db, account.id)).toBeNull();
  expect(await completion(db, account.id)).toEqual({ completed_at_ms: expect.any(Number) });
});
