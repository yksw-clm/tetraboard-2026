import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { oauthDatabaseNow as now } from "../../../apps/worker/src/adapters/account/providerAuthorizationClock";
import {
  captureArchive,
  openPrepared,
  openRestored,
  readBoundary,
  sealArchive,
  sealSource,
  stageRestore,
  unsealArchive,
  type Query,
} from "../oauthBoundaryRecovery";
import { backupReleasesSql, drainBoundarySql } from "../oauthBoundarySql";
import { deletionDeploymentCounts } from "../deletionDeployment";
import { configuredDatabase } from "../oauthBoundaryConfig";

const sourceId = "196b58e7-0df3-40db-b3ec-d196c88241bf";
const targetId = "23e8f110-b08a-4464-8beb-ec16cdd19f1c";
const key = "same-provider-hmac-key-for-production-tests";
const hash = "a".repeat(64);
const laterHash = "b".repeat(64);
const oldInsertUser =
  "INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('raw','','raw@example.test',1,1,1)";
const oldInsertCredential =
  "INSERT INTO account(id,userId,providerId,accountId,createdAt,updatedAt) VALUES('old','owner','discord','identity',1,1)";
const oldAccept = `INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash,avatar_key,provider,revocation_token)
  SELECT u.id,1,'new',u.avatarKey,a.providerId,a.accessToken FROM user u LEFT JOIN account a ON a.userId=u.id WHERE u.id='owner'`;
const oldFinish =
  "UPDATE deleted_accounts SET completed_at_ms=1,avatar_key=NULL,provider=NULL,revocation_token=NULL WHERE id='old'";

function fixture() {
  const db = new Database(":memory:");
  const directory = new URL("../../../apps/worker/migrations/", import.meta.url);
  const files = readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  db.exec("PRAGMA foreign_keys=ON");
  const cutover = files.indexOf("0069_oauth_write_boundary.sql");
  for (const file of files.slice(0, cutover))
    db.exec(readFileSync(new URL(file, directory), "utf8"));
  db.exec(`INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('owner','','owner@example.test',1,1,1);
    INSERT INTO account(id,userId,providerId,accountId,createdAt,updatedAt) VALUES('existing','owner','google','subject',1,1)`);
  for (const file of files.slice(cutover)) db.exec(readFileSync(new URL(file, directory), "utf8"));
  const query: Query = async (sql, ...params) =>
    db
      .query<Record<string, unknown>, (string | number | null)[]>(sql)
      .all(...params.map((value) => (value === null ? null : String(value))));
  return { db, query };
}

async function evidence(query: Query, databaseId = sourceId) {
  const state = await readBoundary(query);
  return {
    environment: "production",
    databaseId,
    challenge: state.challenge,
    checkedAtMs: state.now,
    approved: true,
    record: "protected change record",
    priorIntakeStopped: true,
    priorRevocationStartsStopped: true,
    externalRequestsAccountedFor: true,
    preparationFullyDeployed: true,
    publicTrafficStopped: true,
    targetDetached: true,
    snapshotAndLedgersVerified: true,
    sameServingHmacKey: true,
  };
}

test("実migrationの旧SQLは開閉をまたいでも登録と旧退会受付を拒否し、既存token更新はできる", async () => {
  const { db, query } = fixture();
  using close = db;
  for (const sql of [oldInsertUser, oldInsertCredential, oldAccept])
    expect(() => db.exec(sql)).toThrow(/closed/);
  expect(db.query("SELECT id FROM user WHERE id='raw'").get()).toBeNull();
  db.exec(`UPDATE account SET accessToken='new-compatibility-token' WHERE id='existing';
    UPDATE oauth_write_boundary SET closed_at_ms=${now}-700000`);
  const proof = { ...(await evidence(query)), checkedAtMs: Date.now() - 610000 };
  await openPrepared(query, "production", sourceId, proof);
  for (const sql of [oldInsertUser, oldInsertCredential, oldAccept])
    expect(() => db.exec(sql)).toThrow(/closed/);
  expect(db.query("SELECT accessToken FROM account WHERE id='existing'").get()).toEqual({
    accessToken: "new-compatibility-token",
  });
  await expect(openPrepared(query, "production", sourceId, proof)).rejects.toThrow();
});

test("識別可能な旧受付が残る場合と照会後の旧完了は、D1最終更新で10分判定する", async () => {
  const { db, query } = fixture();
  using close = db;
  db.exec(`UPDATE oauth_write_boundary SET closed_at_ms=${now}-700000;
    INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES('old',1,'old');
    UPDATE deleted_accounts SET provider='google',revocation_token='legacy' WHERE id='old';
    INSERT INTO deletion_provider_holds VALUES('old','google','hash');`);
  const proof = { ...(await evidence(query)), checkedAtMs: Date.now() - 610000 };
  await expect(openPrepared(query, "production", sourceId, proof)).rejects.toThrow();
  db.exec(`UPDATE deleted_accounts SET revocation_token=NULL WHERE id='old';
    DELETE FROM deletion_provider_holds;${oldFinish}`);
  await expect(openPrepared(query, "production", sourceId, proof)).rejects.toThrow();
  db.exec(`UPDATE oauth_write_boundary SET legacy_changed_at_ms=${now}-601000`);
  await openPrepared(query, "production", sourceId, proof);
  expect((await readBoundary(query)).phase).toBe("open");
});

test("旧完了SQLは新台帳やHMAC保留・未確定送信が残るジョブを消化できない", () => {
  const { db } = fixture();
  using close = db;
  db.exec(`INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES('old',1,'old');
    INSERT INTO deletion_revocations(account_id,provider,token,require_success) VALUES('old','google','sealed',1);
    INSERT INTO deletion_provider_holds VALUES('old','google','hash');
    INSERT INTO deletion_revocation_attempts VALUES('claim','old','google');`);
  expect(() => db.exec(oldFinish)).toThrow(/revocation pending/);
  expect(db.query("SELECT completed_at_ms FROM deleted_accounts WHERE id='old'").get()).toEqual({
    completed_at_ms: null,
  });
  expect(db.query("SELECT COUNT(*) AS attempts FROM deletion_revocation_attempts").get()).toEqual({
    attempts: 1,
  });
});

test("タグやDBの照会だけでは開放せず、未確認、future時刻、別環境、実行中claimを拒否する", async () => {
  const { db, query } = fixture();
  using close = db;
  db.exec(`UPDATE oauth_write_boundary SET closed_at_ms=${now}-700000`);
  const proof = { ...(await evidence(query)), checkedAtMs: Date.now() - 610000 };
  const counts = async (sql: string) => (await query(sql))[0]!;
  expect(await deletionDeploymentCounts(counts, true, sourceId)).toMatchObject({ unidentified: 0 });
  for (const change of [
    { preparationFullyDeployed: false },
    { externalRequestsAccountedFor: false },
    { databaseId: targetId },
    { environment: "development" },
    { checkedAtMs: Date.now() + 60_000 },
    { checkedAtMs: Date.now() },
    { approved: false },
  ])
    await expect(
      openPrepared(query, "production", sourceId, { ...proof, ...change }),
    ).rejects.toThrow();
  db.exec(`INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash,revocation_claim_until_ms)
    VALUES('old',1,'old',${now}+10000)`);
  await expect(openPrepared(query, "production", sourceId, proof)).rejects.toThrow();
  expect((await readBoundary(query)).phase).toBe("preparing");
  expect(await configuredDatabase("production")).toBe(sourceId);
  expect(await configuredDatabase("development")).not.toBe(sourceId);
});

test("復元は同じ環境・鍵の退避に従い、新しい確定値を維持し、期限切れは戻さない", async () => {
  const source = fixture(),
    target = fixture();
  using closeSource = source.db,
    closeTarget = target.db;
  source.db.exec(
    `UPDATE oauth_write_boundary SET phase='open',database_id='${sourceId}',opened_at_ms=${now}`,
  );
  for (const { db } of [source, target]) {
    db.exec(`INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES('old',1,'old');
      INSERT INTO deletion_provider_holds VALUES('old','google','hash');
      INSERT INTO deletion_revocations(account_id,provider,token,require_success) VALUES('old','google','sealed',1);`);
  }
  source.db.exec(`INSERT INTO deletion_provider_releases VALUES
    ('google','${hash}',${now}-500),('discord','${laterHash}',${now}-601000),
    ('google','${"c".repeat(64)}',${now}-500)`);
  target.db.exec(`INSERT INTO deletion_provider_releases VALUES('google','${hash}',${now});
    UPDATE oauth_write_boundary SET phase='open',database_id='${sourceId}',opened_at_ms=${now}`);
  const addRelease = source.db.prepare(
    `INSERT INTO deletion_provider_releases VALUES('discord',?,${now}-500)`,
  );
  for (let i = 1; i <= 51; i++) addRelease.run(String(i).padStart(64, "0"));
  const state = await readBoundary(source.query);
  await source.query(drainBoundarySql, "a".repeat(32), state.challenge, sourceId);
  const sealProof = await evidence(source.query);
  await sealSource(source.query, "production", sourceId, sealProof);
  await sealSource(source.query, "production", sourceId, sealProof);
  const first = String(1).padStart(64, "0");
  let pruned = false;
  const pruneBetweenPages: Query = async (sql, ...params) => {
    const rows = await source.query(sql, ...params);
    if (sql === backupReleasesSql && !pruned) {
      expect(rows).toHaveLength(50);
      expect(rows[0]?.subject_hash).toBe(first);
      expect(() =>
        source.db.prepare("DELETE FROM deletion_provider_releases WHERE subject_hash=?").run(first),
      ).toThrow(/source is sealed/);
      pruned = true;
    }
    return rows;
  };
  const backup = await captureArchive(
    pruneBetweenPages,
    "production",
    sourceId,
    targetId,
    await evidence(source.query),
  );
  expect(pruned).toBe(true);
  expect(backup.releases).toHaveLength(53);
  const contents: unknown = JSON.parse(sealArchive(backup, key));
  expect(() =>
    unsealArchive(
      contents,
      "different-key-for-development-tests",
      "production",
      sourceId,
      targetId,
    ),
  ).toThrow();
  expect(() => unsealArchive(contents, key, "development", sourceId, targetId)).toThrow();
  const archive = unsealArchive(contents, key, "production", sourceId, targetId);
  await expect(
    openRestored(source.query, target.query, archive, await evidence(target.query, targetId)),
  ).rejects.toThrow();
  const latest = target.db.query("SELECT released_at_ms FROM deletion_provider_releases").get();
  const interrupted: Query = async (sql, ...params) => {
    if (sql.startsWith("INSERT INTO deletion_provider_releases"))
      throw new DOMException("Timeout", "TimeoutError");
    return target.query(sql, ...params);
  };
  await expect(
    stageRestore(source.query, interrupted, archive, await evidence(target.query, targetId)),
  ).rejects.toThrow();
  expect(await readBoundary(target.query)).toMatchObject({
    phase: "restoring",
    databaseId: targetId,
  });
  await expect(
    openRestored(source.query, target.query, archive, await evidence(target.query, targetId)),
  ).rejects.toThrow();
  await stageRestore(source.query, target.query, archive, await evidence(target.query, targetId));
  await stageRestore(source.query, target.query, archive, await evidence(target.query, targetId));
  expect(
    target.db
      .query("SELECT released_at_ms FROM deletion_provider_releases WHERE subject_hash=?")
      .get(hash),
  ).toEqual(latest);
  expect(await readBoundary(target.query)).toMatchObject({
    phase: "restoring",
    databaseId: targetId,
  });
  target.db.exec(`DELETE FROM deletion_provider_releases WHERE subject_hash='${"c".repeat(64)}'`);
  await expect(
    openRestored(source.query, target.query, archive, await evidence(target.query, targetId)),
  ).rejects.toThrow();
  await stageRestore(source.query, target.query, archive, await evidence(target.query, targetId));
  target.db.exec("DELETE FROM deletion_provider_holds");
  await expect(
    openRestored(source.query, target.query, archive, await evidence(target.query, targetId)),
  ).rejects.toThrow();
  target.db.exec("INSERT INTO deletion_provider_holds VALUES('old','google','hash')");
  await openRestored(source.query, target.query, archive, await evidence(target.query, targetId));
  expect(await readBoundary(target.query)).toMatchObject({ phase: "open", databaseId: targetId });
  expect(target.db.query("SELECT COUNT(*) AS count FROM deletion_provider_releases").get()).toEqual(
    { count: 53 },
  );
  expect(
    target.db.query("SELECT COUNT(*) AS count FROM deletion_revocation_attempts").get(),
  ).toEqual({ count: 0 });
  await expect(
    stageRestore(source.query, target.query, archive, await evidence(target.query, targetId)),
  ).rejects.toThrow();
});
