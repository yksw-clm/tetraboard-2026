import type { DeletionVerification } from "@tetraboard/context-privacy";
import { sessionExpiryMsSql } from "../account/sessionExpiry";

export type { DeletionVerification };

export const deletionDatabaseNow = "MAX(?5,CAST(unixepoch('now','subsec')*1000 AS INTEGER))";

export const verifiedDeletionSql = `EXISTS(
  SELECT 1 FROM deletion_challenges c JOIN deletion_flows f ON f.account_id=c.account_id
    JOIN session s ON s.id=c.verified_session_id AND s.userId=c.account_id
  WHERE c.account_id=?1 AND s.id=?2 AND f.id=?3 AND c.id=?4 AND c.verified_at_ms IS NOT NULL
    AND f.expires_at_ms>${deletionDatabaseNow} AND c.expires_at_ms>${deletionDatabaseNow}
    AND ${sessionExpiryMsSql("s.expiresAt")}>${deletionDatabaseNow}
    AND NOT EXISTS(SELECT 1 FROM deleted_accounts WHERE id=?1))`;

export function deletionVerificationParams(proof: DeletionVerification, now: number) {
  return [proof.accountId, proof.sessionId, proof.flowId, proof.challengeId, now] as const;
}

export async function hasVerifiedDeletion(
  db: D1Database,
  proof: DeletionVerification,
  now: number,
) {
  return Boolean(
    await db
      .prepare(`SELECT 1 WHERE ${verifiedDeletionSql}`)
      .bind(...deletionVerificationParams(proof, now))
      .first(),
  );
}
