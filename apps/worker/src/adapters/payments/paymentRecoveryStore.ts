import type {
  PaymentReconciliationErrorKind,
  SubscriptionLease,
} from "@tetraboard/context-payments";

export const pendingPaymentSql = "requested_gen>reconciled_gen";
const pendingPageSize = 100;

export async function readPendingPayments(db: D1Database, after: string | null) {
  const { results } = await db
    .prepare(`SELECT subscription_id AS subscriptionId, last_error, attempts
      FROM payment_subscriptions WHERE ${pendingPaymentSql} AND subscription_id>?
      ORDER BY subscription_id LIMIT ?`)
    .bind(after ?? "", pendingPageSize + 1)
    .all<{
      subscriptionId: string;
      last_error: PaymentReconciliationErrorKind | null;
      attempts: number;
    }>();
  const subscriptions = results.slice(0, pendingPageSize);
  const nextCursor =
    results.length > pendingPageSize ? subscriptions[pendingPageSize - 1].subscriptionId : null;
  return { subscriptions, nextCursor };
}

type MissingCandidate = {
  requestedGen: number;
  updatedAtMs: number;
  attempts: number;
  leaseToken: string | null;
};

export function readMissingCandidate(db: D1Database, id: string) {
  return db
    .prepare(`SELECT requested_gen AS requestedGen, updated_at_ms AS updatedAtMs, attempts, lease_token AS leaseToken
      FROM payment_subscriptions WHERE subscription_id=? AND last_error='missing' AND ${pendingPaymentSql}`)
    .bind(id)
    .first<MissingCandidate>();
}

export async function confirmMissingPayment(
  db: D1Database,
  id: string,
  candidate: MissingCandidate,
  nowMs: number,
) {
  const token = crypto.randomUUID();
  // Stripe の確認中に照合や受付が進んでいた場合は、その結果で確認済みにしません。
  const [claimed, confirmed] = await db.batch([
    db
      .prepare(`UPDATE payment_subscriptions SET lease_token=?1, lease_expires_at_ms=?2
      WHERE subscription_id=?3 AND last_error='missing' AND ${pendingPaymentSql}
        AND requested_gen=?4 AND updated_at_ms=?5 AND attempts=?6 AND lease_token IS ?7
        AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms<?8)`)
      .bind(
        token,
        nowMs + 60_000,
        id,
        candidate.requestedGen,
        candidate.updatedAtMs,
        candidate.attempts,
        candidate.leaseToken,
        nowMs,
      ),
    db
      .prepare(`UPDATE payment_subscriptions SET match_state='missing', member_until_ms=NULL,
      reconciled_gen=requested_gen, reconciled_at_ms=?1, updated_at_ms=?1,
      last_error=NULL, missing_confirmed_at_ms=?1, missing_confirmed_gen=requested_gen, reconciliation_progress=NULL,
      attempts=0, next_attempt_at_ms=NULL, lease_token=NULL, lease_expires_at_ms=NULL
      WHERE subscription_id=?2 AND lease_token=?3 AND lease_expires_at_ms>=?1`)
      .bind(nowMs, id, token),
    db
      .prepare(`UPDATE payment_webhook_events SET processed_at_ms=?
      WHERE subscription_id=? AND processed_at_ms IS NULL AND changes()=1`)
      .bind(nowMs, id),
  ]);
  return claimed.meta.changes === 1 && confirmed.meta.changes === 1;
}

export async function saveConfirmedMissingPayment(
  db: D1Database,
  id: string,
  lease: SubscriptionLease,
  nowMs: number,
) {
  const [updated] = await db.batch<{ pending: number }>([
    db
      .prepare(`UPDATE payment_subscriptions SET member_until_ms=NULL,
      reconciled_gen=?1, reconciled_at_ms=?2, updated_at_ms=?2,
      last_error=NULL, reconciliation_progress=NULL,
      attempts=0, next_attempt_at_ms=NULL, lease_token=NULL, lease_expires_at_ms=NULL
      WHERE subscription_id=?3 AND lease_token=?4 AND lease_expires_at_ms>=?2
        AND match_state='missing' AND missing_confirmed_gen IS NOT NULL
      RETURNING requested_gen>reconciled_gen AS pending`)
      .bind(lease.generation, nowMs, id, lease.token),
    db
      .prepare(`UPDATE payment_webhook_events SET processed_at_ms=?1
      WHERE subscription_id=?2 AND processed_at_ms IS NULL AND changes()=1
        AND EXISTS(SELECT 1 FROM payment_subscriptions WHERE subscription_id=?2 AND requested_gen=reconciled_gen)`)
      .bind(nowMs, id),
  ]);
  const row = updated.results[0];
  return row
    ? {
        pending: Boolean(row.pending),
        matchState: "missing" as const,
        accountId: null,
        open: false,
        openMatchedCount: 0,
      }
    : null;
}
