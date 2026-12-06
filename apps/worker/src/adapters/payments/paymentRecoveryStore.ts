import type { PaymentReconciliationErrorKind } from "@tetraboard/context-payments";
import type { MatchedStripeAccountBinding } from "./stripeAccountBinding";
import { stopBadgeHistory } from "./paymentBadgeRestriction";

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
  binding: MatchedStripeAccountBinding,
  id: string,
  candidate: MissingCandidate,
  nowMs: number,
) {
  const { db, accountId, livemode } = binding;
  const token = crypto.randomUUID();
  // Stripe の確認中に照合や受付が進んでいた場合は、その結果で確認済みにしません。
  const [claimed, confirmed] = await db.batch([
    db
      .prepare(`UPDATE payment_subscriptions SET lease_token=?1, lease_expires_at_ms=?2
      WHERE subscription_id=?3 AND last_error='missing' AND ${pendingPaymentSql}
        AND requested_gen=?4 AND updated_at_ms=?5 AND attempts=?6 AND lease_token IS ?7
        AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms<?8)
        AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?9 AND livemode=?10)`)
      .bind(
        token,
        nowMs + 60_000,
        id,
        candidate.requestedGen,
        candidate.updatedAtMs,
        candidate.attempts,
        candidate.leaseToken,
        nowMs,
        accountId,
        Number(livemode),
      ),
    db
      .prepare(`UPDATE payment_subscriptions SET match_state='missing', member_until_ms=NULL,
      reconciled_gen=requested_gen, reconciled_at_ms=?1, updated_at_ms=?1,
      last_error=NULL, missing_confirmed_at_ms=?1, missing_confirmed_gen=requested_gen, missing_confirmed_account_id=?4, reconciliation_progress=NULL,
      attempts=0, next_attempt_at_ms=NULL, lease_token=NULL, lease_expires_at_ms=NULL
      WHERE subscription_id=?2 AND lease_token=?3 AND lease_expires_at_ms>=?1`)
      .bind(nowMs, id, token, accountId),
    db
      .prepare(`UPDATE payment_webhook_events SET processed_at_ms=?
      WHERE subscription_id=? AND processed_at_ms IS NULL AND changes()=1`)
      .bind(nowMs, id),
    ...stopBadgeHistory(
      binding,
      id,
      nowMs,
      `EXISTS(SELECT 1 FROM payment_subscriptions
      WHERE subscription_id=?3 AND match_state='missing' AND missing_confirmed_at_ms=?4
        AND missing_confirmed_account_id=?1 AND missing_confirmed_gen=?5)`,
      candidate.requestedGen,
    ),
  ]);
  return claimed.meta.changes === 1 && confirmed.meta.changes === 1;
}

const openSubscriptionForSummary =
  "ended_at_ms IS NULL AND status NOT IN ('canceled', 'incomplete_expired')";

export function readPaymentSummary(db: D1Database) {
  return db
    .prepare(`SELECT
    COUNT(*) FILTER (WHERE ${pendingPaymentSql}) AS pending,
    COUNT(*) FILTER (WHERE match_state='missing') AS missing,
    COUNT(*) FILTER (WHERE match_state='unmatched') AS unmatched,
    COUNT(*) FILTER (WHERE match_state='unmatched' AND ${openSubscriptionForSummary}) AS unmatchedOpen,
    COUNT(*) FILTER (WHERE match_state='wrong_price') AS wrongPrice,
    COUNT(*) FILTER (WHERE match_state='wrong_price' AND ${openSubscriptionForSummary}) AS wrongPriceOpen
    FROM payment_subscriptions`)
    .first<{
      pending: number;
      missing: number;
      unmatched: number;
      unmatchedOpen: number;
      wrongPrice: number;
      wrongPriceOpen: number;
    }>();
}
