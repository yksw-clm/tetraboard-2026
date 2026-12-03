import { deletionGuard, type DeletionBatch } from "../../db/deletionGuard";

export function queueDeletedSupporter(db: D1Database, accountId: string, now: number) {
  return [
    db
      .prepare(`INSERT INTO payment_deletion_handoff (account_id,requested_at_ms,updated_at_ms)
      SELECT id,requested_at_ms,?2 FROM deleted_accounts WHERE id=?1 AND changes()=1
      ON CONFLICT(account_id) DO UPDATE SET requested_gen=requested_gen+1,
        updated_at_ms=excluded.updated_at_ms`)
      .bind(accountId, now),
  ];
}

export function captureSupporterDeletion(db: D1Database, deletion: DeletionBatch, now: number) {
  const guard = deletionGuard(deletion);
  return [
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
          OR EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=?1))
        AND ${guard.sql}
      ON CONFLICT(account_id) DO UPDATE SET requested_gen=requested_gen+1,
        updated_at_ms=excluded.updated_at_ms`)
      .bind(deletion.accountId, now, deletion.batchReceipt),
  ];
}
