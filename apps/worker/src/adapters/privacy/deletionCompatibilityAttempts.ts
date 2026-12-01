import type { DeletionRevocation, DeletionRevocationClaim } from "@tetraboard/context-privacy";
import { deletionWritesAvailable } from "../account/oauthWriteBoundary";
import { releaseProviderHoldStatements } from "./deletionProviderHolds";
import { minimumRevocationClaimToSendMs, revocationDatabaseNow } from "./revocationTiming";

export async function markCompatibilitySending(
  db: D1Database,
  databaseId: string | undefined,
  accountId: string,
  revoke: DeletionRevocation,
  claim: DeletionRevocationClaim,
  now: number,
) {
  const source = revoke.legacy
    ? "deleted_accounts WHERE id=?1 AND revocation_token=?3"
    : "deletion_revocations WHERE account_id=?1 AND token=?3";
  const result = await db
    .prepare(`INSERT INTO deletion_compatibility_attempts(claim_id)
      SELECT ?4 FROM ${source} AND provider IS ?2 AND revocation_claim_id=?4
        AND revocation_claim_until_ms>=${revocationDatabaseNow}+${minimumRevocationClaimToSendMs}
        AND ${deletionWritesAvailable(databaseId)}
      ON CONFLICT(claim_id) DO NOTHING`)
    .bind(accountId, revoke.provider, revoke.token, claim.id, now)
    .run();
  return result.meta.changes === 1;
}

export async function recordCompatibilityResult(
  db: D1Database,
  accountId: string,
  revoke: DeletionRevocation,
  claim: DeletionRevocationClaim,
  result: "success" | "rejected",
  now: number,
) {
  // 互換経路では再試行の成功後も、別の不明な送信の記録は残します。
  const resolve = db
    .prepare("DELETE FROM deletion_compatibility_attempts WHERE claim_id=?")
    .bind(claim.id);
  if (result === "rejected") {
    const table = revoke.legacy ? "deleted_accounts" : "deletion_revocations";
    const idColumn = revoke.legacy ? "id" : "account_id";
    await db.batch([
      db
        .prepare(`UPDATE ${table} SET revocation_claim_id=NULL,revocation_claim_until_ms=NULL
        WHERE ${idColumn}=? AND provider IS ? AND revocation_claim_id=?`)
        .bind(accountId, revoke.provider, claim.id),
      resolve,
    ]);
    return false;
  }
  const owned = `provider IS ?2 AND revocation_claim_id=?4
    AND revocation_claim_until_ms>${revocationDatabaseNow}`;
  const statement = revoke.legacy
    ? db.prepare(`UPDATE deleted_accounts SET provider=NULL,revocation_token=NULL,
        revocation_claim_id=NULL,revocation_claim_until_ms=NULL
      WHERE id=?1 AND revocation_token=?3 AND ${owned} RETURNING 1 AS changed`)
    : db.prepare(
        `DELETE FROM deletion_revocations WHERE account_id=?1 AND token=?3 AND ${owned} RETURNING 1 AS changed`,
      );
  const [consumed] = await db.batch([
    statement.bind(accountId, revoke.provider, revoke.token, claim.id, now),
    ...releaseProviderHoldStatements(db, accountId, revoke.provider),
    resolve,
  ]);
  return consumed.results.length === 1;
}
