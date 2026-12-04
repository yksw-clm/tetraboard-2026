import { oauthDatabaseNow } from "../account/providerAuthorizationClock";
import { deletionGuard, type DeletionBatch } from "../../db/deletionGuard";

export function queueDeletedSupporter(db: D1Database, accountId: string, now: number) {
  return [
    db
      .prepare(`INSERT INTO payment_deletion_handoff (account_id,requested_at_ms,updated_at_ms,requested_gen)
      SELECT id,requested_at_ms,?2,changes() FROM deleted_accounts WHERE id=?1 AND changes()>0
        AND NOT EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase IN ('draining','sealed'))
      ON CONFLICT(account_id) DO UPDATE SET requested_gen=requested_gen+excluded.requested_gen,
        updated_at_ms=excluded.updated_at_ms,next_attempt_at_ms=0
      WHERE requested_at_ms=excluded.requested_at_ms`)
      .bind(accountId, now),
  ];
}

export function captureSupporterDeletion(db: D1Database, deletion: DeletionBatch, now: number) {
  const guard = deletionGuard(deletion);
  return [
    db
      .prepare(`UPDATE payment_subscriptions SET requested_gen=requested_gen+1,
      next_attempt_at_ms=NULL WHERE account_id=?1 AND ${guard.sql}`)
      .bind(...guard.params()),
    db
      .prepare(`UPDATE payment_checkout_attempts SET state='withdrawn',holds_slot=0
      WHERE account_id=?1 AND first_sent_at_ms IS NULL AND holds_slot=1 AND ${guard.sql}`)
      .bind(...guard.params()),
    db
      .prepare(`UPDATE payment_cancellation_requests SET status='withdrawn'
      WHERE account_id=?1 AND first_sent_at_ms IS NULL AND status='pending' AND ${guard.sql}`)
      .bind(...guard.params()),
    db
      .prepare(`INSERT INTO payment_deletion_handoff (account_id,requested_at_ms,updated_at_ms)
      SELECT id,requested_at_ms,?2 FROM deleted_accounts WHERE id=?1
        AND (EXISTS(SELECT 1 FROM payment_checkout_attempts WHERE account_id=?1)
          OR EXISTS(SELECT 1 FROM payment_cancellation_requests WHERE account_id=?1)
          OR EXISTS(SELECT 1 FROM payment_subscriptions WHERE account_id=?1)
          OR EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=?1)
          OR EXISTS(SELECT 1 FROM payment_checkout_sessions WHERE account_id=?1))
        AND ${guard.sql}
      ON CONFLICT(account_id) DO UPDATE SET requested_gen=requested_gen+1,
        updated_at_ms=excluded.updated_at_ms,next_attempt_at_ms=0
      WHERE requested_at_ms=excluded.requested_at_ms`)
      .bind(deletion.accountId, now, deletion.batchReceipt),
  ];
}

export async function completePaymentDeletionHandoff(
  db: D1Database,
  accountId: string,
  requestedAtMs: number,
  observedGeneration: number,
  leaseToken: string,
  boundary: string,
) {
  const result = await db
    .prepare(`UPDATE payment_deletion_handoff SET completed_gen=?3
    WHERE account_id=?1 AND requested_at_ms=?2 AND requested_gen=?3 AND completed_gen<?3
      AND lease_token=?4 AND lease_until_ms>${oauthDatabaseNow} AND ${boundary}
      AND EXISTS(SELECT 1 FROM deleted_accounts WHERE id=?1 AND requested_at_ms=?2)
      AND NOT EXISTS(SELECT 1 FROM payment_withdrawal_work WHERE account_id=?1 AND requested_at_ms=?2 AND pending=1)`)
    .bind(accountId, requestedAtMs, observedGeneration, leaseToken)
    .run();
  return result.meta.changes === 1;
}
