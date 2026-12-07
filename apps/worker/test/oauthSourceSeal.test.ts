import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, expect, test } from "vitest";
import {
  captureArchive,
  openRestored,
  readBoundary,
  sealSource,
  stageRestore,
  type Query,
} from "../../../scripts/ci/oauthBoundaryRecovery";
import { drainBoundarySql, stageBoundarySql } from "../../../scripts/ci/oauthBoundarySql";
import { oauthDatabaseNow as now } from "../src/adapters/account/providerAuthorizationClock";
import { D1DeletionJobs } from "../src/adapters/privacy/deletionJobs";

const bindings = env as typeof env & {
  OAUTH_CUTOVER_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
  OAUTH_SEAL_SOURCE_DB: D1Database;
  OAUTH_SEAL_TARGET_DB: D1Database;
};
const [source, target] = [bindings.OAUTH_SEAL_SOURCE_DB, bindings.OAUTH_SEAL_TARGET_DB];
const sourceId = env.OAUTH_WRITE_DB_ID;
const targetId = "801e1084-42fe-41e4-8dee-6fae01b13973";
const [googleHash, discordHash, deferredHash] = ["a".repeat(64), "b".repeat(64), "d".repeat(64)];
const query =
  (db: D1Database): Query =>
  async (sql, ...params) =>
    (
      await db
        .prepare(sql)
        .bind(...params)
        .all<Record<string, unknown>>()
    ).results;
const sourceQuery = query(source);
const targetQuery = query(target);

beforeAll(async () => {
  for (const db of [source, target]) await applyD1Migrations(db, bindings.OAUTH_CUTOVER_MIGRATIONS);
});

async function proof(db: Query, databaseId: string = sourceId) {
  const state = await readBoundary(db);
  return {
    environment: "development",
    databaseId,
    challenge: state.challenge,
    checkedAtMs: state.now,
    approved: true,
    record: "approved test evidence",
    publicTrafficStopped: true,
    priorIntakeStopped: true,
    priorRevocationStartsStopped: true,
    externalRequestsAccountedFor: true,
    targetDetached: true,
    snapshotAndLedgersVerified: true,
    sameServingHmacKey: true,
  };
}

async function drain(db: Query) {
  const state = await readBoundary(db);
  return db(drainBoundarySql, crypto.randomUUID().replaceAll("-", ""), state.challenge, sourceId);
}

async function strictJob(db: Query, id: string, provider: string, hash: string, confirmed = false) {
  await db("INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES (?,1,?)", id, id);
  await db("INSERT INTO deletion_provider_holds VALUES (?,?,?)", id, provider, hash);
  await db(
    `INSERT INTO deletion_revocations(account_id,provider,token,require_success,revocation_confirmed)
    VALUES (?,?,?,1,?)`,
    id,
    provider,
    confirmed ? "" : "credential",
    Number(confirmed),
  );
}

async function claim(store: D1DeletionJobs, id: string) {
  const [revoke] = await store.readRevocations(id);
  const acquired = await store.claimRevocation(id, revoke, Date.now());
  if (!acquired) throw new Error("Test claim could not be acquired");
  return { revoke, acquired };
}

test("実D1二台で未送信・未確定を排出し、最後の照合後も返信・回収・旧SQLで台帳が変わらない", async () => {
  await sourceQuery(
    `UPDATE oauth_write_boundary SET phase='open',database_id=?,opened_at_ms=${now}`,
    sourceId,
  );
  await strictJob(sourceQuery, "google", "google", googleHash);
  for (const db of [sourceQuery, targetQuery]) {
    await strictJob(db, "discord", "discord", discordHash);
    await strictJob(db, "deferred", "google", deferredHash, true);
  }
  const from = new D1DeletionJobs(source, undefined, sourceId);
  const sent = await claim(from, "google");
  const unsent = await claim(from, "discord");
  expect(await from.markRevocationSending("google", sent.revoke, sent.acquired, Date.now())).toBe(
    true,
  );
  await sourceQuery(
    `UPDATE deletion_revocations SET revocation_claim_until_ms=${now}-1 WHERE revocation_claim_id IS NOT NULL`,
  );
  await expect(drain(sourceQuery)).rejects.toThrow(/legacy revocations to drain first/);
  expect((await readBoundary(sourceQuery)).phase).toBe("open");

  // 送信前に停止した実行者が拒否の結果を確定してから、入口だけを閉じます。
  await from.recordRevocationResult(
    "discord",
    unsent.revoke,
    unsent.acquired,
    "rejected",
    Date.now(),
  );
  await drain(sourceQuery);
  const draining = await proof(sourceQuery);
  expect(await from.readJobs(10)).toEqual([]);
  expect(await from.claimRevocation("discord", unsent.revoke, Date.now())).toBeNull();
  expect(
    await from.markRevocationSending("discord", unsent.revoke, unsent.acquired, Date.now()),
  ).toBe(false);
  await expect(
    sourceQuery(
      "INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES ('late',1,'late')",
    ),
  ).rejects.toThrow(/source is draining/);
  await expect(sealSource(sourceQuery, "development", sourceId, draining)).rejects.toThrow(
    /unresolved/,
  );
  await expect(
    captureArchive(sourceQuery, "development", sourceId, targetId, draining),
  ).rejects.toThrow(/not sealed/);
  const premature: Parameters<typeof openRestored>[2] = {
    format: 2,
    environment: "development",
    source: sourceId,
    target: targetId,
    sourceChallenge: draining.challenge,
    challenge: "d".repeat(32),
    capturedAt: draining.checkedAtMs,
    protectedDigest: "e".repeat(64),
    releases: [],
  };
  await expect(
    openRestored(sourceQuery, targetQuery, premature, await proof(targetQuery, targetId)),
  ).rejects.toThrow(/Source snapshot is unverified/);
  expect((await readBoundary(targetQuery)).phase).toBe("preparing");
  expect(
    await from.recordRevocationResult("google", sent.revoke, sent.acquired, "success", Date.now()),
  ).toBe(true);
  await sourceQuery(
    `INSERT INTO deletion_provider_releases VALUES ('discord',?,${now}-601000)`,
    "f".repeat(64),
  );
  await sealSource(sourceQuery, "development", sourceId, await proof(sourceQuery));
  const archive = await captureArchive(
    sourceQuery,
    "development",
    sourceId,
    targetId,
    await proof(sourceQuery),
  );
  expect(archive.releases.map(([provider, hash]) => [provider, hash])).toEqual([
    ["google", googleHash],
  ]);
  expect(await sourceQuery(stageBoundarySql, archive.challenge, targetId, sourceId)).toEqual([]);
  await expect(
    stageRestore(sourceQuery, sourceQuery, archive, await proof(sourceQuery, targetId)),
  ).rejects.toThrow();
  await stageRestore(sourceQuery, targetQuery, archive, await proof(targetQuery, targetId));
  const approved = await proof(targetQuery, targetId);
  await openWithLateWrites(archive, approved, from, sent);
  expect((await readBoundary(sourceQuery)).phase).toBe("sealed");
  expect((await readBoundary(targetQuery)).phase).toBe("open");
  for (const db of [sourceQuery, targetQuery])
    expect(
      await db(
        "SELECT provider,subject_hash,released_at_ms FROM deletion_provider_releases WHERE subject_hash=?",
        googleHash,
      ),
    ).toEqual([
      { provider: "google", subject_hash: googleHash, released_at_ms: archive.releases[0]?.[2] },
    ]);
});

async function openWithLateWrites(
  archive: Parameters<typeof openRestored>[2],
  evidence: unknown,
  from: D1DeletionJobs,
  sent: Awaited<ReturnType<typeof claim>>,
) {
  const [deferred] = await from.readRevocations("deferred");
  let injected = false;
  const late: Query = async (sql, ...params) => {
    if (!injected) {
      injected = true;
      // openRestored はここまでに元DBを最後まで照合済みです。
      expect(
        await from.recordRevocationResult(
          "google",
          sent.revoke,
          sent.acquired,
          "success",
          Date.now(),
        ),
      ).toBe(false);
      await expect(
        from.releaseConfirmedRevocation("deferred", deferred, Date.now()),
      ).rejects.toThrow(/source is sealed/);
      await expect(
        sourceQuery(`DELETE FROM deletion_provider_releases WHERE released_at_ms<=${now}-600000`),
      ).rejects.toThrow(/source is sealed/);
      await expect(
        sourceQuery("UPDATE deleted_accounts SET completed_at_ms=1 WHERE id='google'"),
      ).rejects.toThrow(/source is sealed/);
      await expect(
        sourceQuery("DELETE FROM deletion_provider_holds WHERE account_id='deferred'"),
      ).rejects.toThrow(/source is sealed/);
      await expect(sourceQuery("UPDATE oauth_write_boundary SET phase='open'")).rejects.toThrow(
        /cannot be reopened/,
      );
      await expect(sourceQuery("DELETE FROM oauth_write_boundary")).rejects.toThrow(
        /cannot be replaced/,
      );
      await expect(
        sourceQuery(
          "INSERT OR REPLACE INTO oauth_write_boundary(id,phase,challenge,closed_at_ms) VALUES (1,'preparing','x',1)",
        ),
      ).rejects.toThrow(/cannot be replaced/);
    }
    return targetQuery(sql, ...params);
  };
  await openRestored(sourceQuery, late, archive, evidence);
  expect(injected).toBe(true);
}

test.each(["legacy", "single"] as const)(
  "互換の%s台帳は事前排出が必要で、再試行後も結果不明の送信を保持する",
  async (kind) => {
    const db = query(env.APP_DB);
    const id = crypto.randomUUID();
    const provider = kind === "legacy" ? "google" : "discord";
    await db(
      "INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES (?,1,?)",
      id,
      id,
    );
    await db("INSERT INTO deletion_provider_holds VALUES (?,?,?)", id, provider, id);
    if (kind === "legacy")
      await db(
        "UPDATE deleted_accounts SET provider=?,revocation_token='credential' WHERE id=?",
        provider,
        id,
      );
    else
      await db(
        "INSERT INTO deletion_revocations(account_id,provider,token,require_success) VALUES (?,?,'credential',0)",
        id,
        provider,
      );
    const [state] = await db("SELECT challenge FROM oauth_write_boundary WHERE id=1");
    const close = () =>
      db(
        drainBoundarySql,
        crypto.randomUUID().replaceAll("-", ""),
        String(state.challenge),
        sourceId,
      );
    await expect(close()).rejects.toThrow(/legacy revocations to drain first/);

    const jobs = new D1DeletionJobs(env.APP_DB, id, sourceId);
    const previous = await claim(jobs, id);
    expect(
      await jobs.markRevocationSending(id, previous.revoke, previous.acquired, Date.now()),
    ).toBe(true);
    expect(
      await jobs.recordRevocationResult(
        id,
        previous.revoke,
        previous.acquired,
        "uncertain",
        Date.now(),
      ),
    ).toBe(false);
    const table = kind === "legacy" ? "deleted_accounts" : "deletion_revocations";
    await db(
      `UPDATE ${table} SET revocation_claim_until_ms=${now}-1 WHERE revocation_claim_id=?`,
      previous.acquired.id,
    );
    const retry = await claim(jobs, id);
    expect(await jobs.markRevocationSending(id, retry.revoke, retry.acquired, Date.now())).toBe(
      true,
    );
    expect(
      await jobs.recordRevocationResult(id, retry.revoke, retry.acquired, "success", Date.now()),
    ).toBe(true);
    expect(await jobs.readRevocations(id)).toEqual([]);
    await jobs.completeJob(id, Date.now());
    expect(
      (await db("SELECT completed_at_ms FROM deleted_accounts WHERE id=?", id))[0]?.completed_at_ms,
    ).toEqual(expect.any(Number));
    expect(await db("SELECT claim_id FROM deletion_compatibility_attempts")).toEqual([
      { claim_id: previous.acquired.id },
    ]);
    await expect(close()).rejects.toThrow(/legacy revocations to drain first/);
    await jobs.recordRevocationResult(
      id,
      previous.revoke,
      previous.acquired,
      "rejected",
      Date.now(),
    );
    expect(await db("SELECT claim_id FROM deletion_compatibility_attempts")).toEqual([]);
    expect(await db("SELECT phase FROM oauth_write_boundary")).toEqual([{ phase: "open" }]);
  },
);
