import { deletionGuard, type DeletionScope } from "../../db/deletionGuard";
import { profileHeaderPrefix, validProfileHeaderKey } from "./profileHeaders";
import { databaseNow, paymentWritesOpen, supporterWritesAvailable } from "./supporterAccess";

const pageSize = 50;
const uploadActive = `o.writes_in_flight>0 AND o.write_lease_until_ms>${databaseNow}`;

export function withdrawProfileHeaderStatements(db: D1Database, deletion: DeletionScope) {
  const guard = deletionGuard(deletion);
  return [
    db
      .prepare(`DELETE FROM profile_headers WHERE account_id=?1 AND ${guard.sql}`)
      .bind(...guard.params()),
    db
      .prepare(`UPDATE profile_header_operations SET state='retired'
      WHERE account_id=?1 AND state<>'retired' AND ${guard.sql}`)
      .bind(...guard.params()),
  ];
}

type CleanupEnv = Pick<Env, "APP_DB" | "OBJECT_STORAGE">;

async function deleteRetiredHeaders(env: CleanupEnv, accountId?: string) {
  const db = env.APP_DB;
  const select = db.prepare(
    `SELECT o.version, o.object_key FROM profile_header_operations o
    LEFT JOIN profile_headers h ON h.account_id=o.account_id
    WHERE o.state='retired' AND h.version IS NOT o.version AND NOT (${uploadActive}) AND
    ${
      accountId === undefined
        ? "(o.object_key IS NOT NULL OR o.expected_version IS NOT h.version)"
        : "o.account_id=?"
    }
    ORDER BY o.expires_at_ms, o.version LIMIT ${pageSize}`,
  );
  const { results } = await (accountId === undefined ? select : select.bind(accountId)).all<{
    version: string;
    object_key: string | null;
  }>();
  if (!results.length) return 0;
  const keys = results.flatMap(({ object_key }) =>
    object_key && validProfileHeaderKey(object_key) ? [object_key] : [],
  );
  if (keys.length) await env.OBJECT_STORAGE.delete(keys);

  const versions = results.map(({ version }) => version);
  const selected = `state='retired' AND version IN (${versions.map(() => "?").join(",")})`;
  if (accountId === undefined) {
    // Preserve the operation binding while its expected version is still usable.
    await db.batch([
      db
        .prepare(`UPDATE profile_header_operations SET object_key=NULL WHERE ${selected}`)
        .bind(...versions),
      db
        .prepare(`DELETE FROM profile_header_operations WHERE ${selected}
        AND expected_version IS NOT
          (SELECT version FROM profile_headers h WHERE h.account_id=profile_header_operations.account_id)`)
        .bind(...versions),
    ]);
  } else {
    await db
      .prepare(`DELETE FROM profile_header_operations WHERE ${selected}`)
      .bind(...versions)
      .run();
  }
  return results.length;
}

export async function deleteWithdrawnProfileHeaders(env: CleanupEnv, accountId: string) {
  await deleteRetiredHeaders(env, accountId);
  const remaining = await env.APP_DB.prepare(
    "SELECT 1 FROM profile_header_operations WHERE account_id=? LIMIT 1",
  )
    .bind(accountId)
    .first();
  if (remaining) throw new Error("Profile header deletion has more work");
}

export async function maintainProfileHeaders(env: Env) {
  if (!(await supporterWritesAvailable(env))) return;
  const db = env.APP_DB;
  await db
    .prepare(
      `UPDATE profile_header_operations SET state='retired' WHERE ${paymentWritesOpen(env)}
      AND version IN (
        SELECT o.version FROM profile_header_operations o
        WHERE o.state='pending' AND o.expires_at_ms<=${databaseNow}
          AND NOT EXISTS (SELECT 1 FROM profile_headers h WHERE h.version=o.version)
        ORDER BY o.expires_at_ms, o.version LIMIT ${pageSize}
      )`,
    )
    .run();
  await deleteRetiredHeaders(env);
  await sweepProfileHeaderObjects(env);
}

async function sweepProfileHeaderObjects(env: Env) {
  const db = env.APP_DB;
  const after = await db
    .prepare("SELECT after_key FROM profile_header_sweep WHERE id=1")
    .first<string>("after_key");
  const page = await env.OBJECT_STORAGE.list({
    prefix: profileHeaderPrefix,
    ...(after ? { startAfter: after } : {}),
    limit: pageSize,
  });
  const keys = page.objects.map((object) => object.key).filter(validProfileHeaderKey);
  if (keys.length) {
    // A key can be written only after its reservation exists and that key is never reused.
    // Late writes after queue deletion have no active reservation and are found on this sweep.
    const { results } = await db
      .prepare(
        `SELECT o.object_key FROM profile_header_operations o
      LEFT JOIN profile_headers h ON h.account_id=o.account_id
      WHERE o.object_key IN (${keys.map(() => "?").join(",")})
        AND (h.version=o.version OR o.state='pending' OR (${uploadActive}))`,
      )
      .bind(...keys)
      .all<{ object_key: string }>();
    const retained = new Set(results.map(({ object_key }) => object_key));
    const orphaned = keys.filter((key) => !retained.has(key));
    if (orphaned.length && (await supporterWritesAvailable(env)))
      await env.OBJECT_STORAGE.delete(orphaned);
  }
  const next = page.truncated ? page.objects.at(-1)?.key : null;
  if (next === undefined) throw new Error("Profile header listing made no progress");
  await db
    .prepare(
      `INSERT INTO profile_header_sweep(id, after_key)
      SELECT 1,?2 WHERE ${paymentWritesOpen(env)}
      ON CONFLICT(id) DO UPDATE SET after_key=excluded.after_key
        WHERE profile_header_sweep.after_key IS ?1`,
    )
    .bind(after, next)
    .run();
}
