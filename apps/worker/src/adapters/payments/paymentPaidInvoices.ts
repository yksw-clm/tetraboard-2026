import type {
  PaidSubscriptionInvoice,
  StripeSubscription,
  SubscriptionLease,
  SubscriptionSnapshot,
} from "@tetraboard/context-payments";
import type { MatchedStripeAccountBinding } from "./stripeAccountBinding";
import { mergeCancellationRenewalSql } from "./cancellationRenewalEvidence";
import { queueDeletedSupporter } from "./supporterHandoff";

type StripeScope = Pick<MatchedStripeAccountBinding, "db" | "accountId" | "livemode">;

export async function recordPaidInvoice(
  scope: StripeScope,
  id: string,
  lease: SubscriptionLease,
  subscription: StripeSubscription,
  invoice: PaidSubscriptionInvoice,
  now: number,
) {
  if (!subscription.correlator) return;
  await scope.db
    .prepare(`INSERT INTO payment_invoice_observations
      (subscription_id,generation,stripe_account_id,livemode,invoice_id,customer_id,correlator,
        price_id,paid_at_ms,amount_paid,period_start_ms,period_end_ms,billing_reason,finalized_at_ms)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?15,?16 WHERE EXISTS(
      SELECT 1 FROM payment_subscriptions WHERE subscription_id=?1 AND requested_gen=?2
        AND lease_token=?13 AND lease_expires_at_ms>=?14)
    AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?3 AND livemode=?4)
    ON CONFLICT DO NOTHING`)
    .bind(
      id,
      lease.generation,
      scope.accountId,
      Number(scope.livemode),
      invoice.id,
      subscription.stripeCustomerId,
      subscription.correlator,
      subscription.supporterPriceId,
      invoice.paidAtMs,
      invoice.amountPaid,
      invoice.periodStartMs,
      invoice.periodEndMs,
      lease.token,
      now,
      invoice.customerId === subscription.stripeCustomerId &&
        invoice.subscriptionId === id &&
        invoice.livemode === scope.livemode
        ? (invoice.billingReason ?? null)
        : null,
      invoice.finalizedAtMs ?? null,
    )
    .run();
}

export function linkPaidInvoices(
  scope: StripeScope,
  id: string,
  lease: SubscriptionLease,
  snapshot: SubscriptionSnapshot,
  now: number,
) {
  const { db } = scope;
  const stillCurrent = `EXISTS(SELECT 1 FROM payment_subscriptions p WHERE p.subscription_id=?1
    AND p.requested_gen=?2 AND p.reconciled_gen=?2 AND p.reconciled_at_ms=?5)`;
  const identity = [id, lease.generation, scope.accountId, Number(scope.livemode), now] as const;
  const cleanup = db
    .prepare(`DELETE FROM payment_invoice_observations WHERE subscription_id=?1
    AND generation<=?2 AND stripe_account_id=?3 AND livemode=?4 AND ${stillCurrent}`)
    .bind(...identity);
  const accountId = snapshot.accountId;
  if (!accountId || !snapshot.correlator || !snapshot.supporterPriceId) return [cleanup];
  const linked = `q.subscription_id=?1 AND q.generation=?2 AND q.stripe_account_id=?3 AND q.livemode=?4
    AND q.customer_id=?8 AND q.correlator=?7 AND q.price_id=?9 AND ${stillCurrent}
    AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?3 AND livemode=?4)
    AND NOT EXISTS(SELECT 1 FROM payment_accounts WHERE stripe_customer_id=?8 AND account_id<>?6)
    AND NOT EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=?6 AND correlator IS NOT ?7)`;
  const values = [
    ...identity,
    accountId,
    snapshot.correlator,
    snapshot.stripeCustomerId,
    snapshot.supporterPriceId,
  ] as const;
  return [
    db
      .prepare(`INSERT INTO payment_withdrawal_invoices
      (stripe_account_id,livemode,invoice_id,account_id,withdrawal_requested_at_ms,
        subscription_id,customer_id,price_id,paid_at_ms,amount_paid,observed_at_ms)
      SELECT ?3,?4,q.invoice_id,d.id,d.requested_at_ms,?1,q.customer_id,q.price_id,q.paid_at_ms,q.amount_paid,?5
      FROM payment_invoice_observations q JOIN deleted_accounts d ON d.id=?6 WHERE ${linked}
      ON CONFLICT DO NOTHING`)
      .bind(...values),
    ...queueDeletedSupporter(db, accountId, now),
    db
      .prepare(`INSERT INTO payment_purchase_review_evidence
      (stripe_account_id,livemode,account_id,kind,reference,counterpart,observed_at_ms)
      SELECT ?3,?4,?6,'duplicate_invoice',q.invoice_id,s.subscription_id,?5
      FROM payment_invoice_observations q JOIN payment_subscriptions s ON s.account_id=?6 AND s.subscription_id<>?1
      WHERE ${linked} AND s.match_state IN ('matched','deleted_account')
        AND MIN(q.period_end_ms,COALESCE(?10,q.period_end_ms))>q.period_start_ms
        AND s.first_paid_at_ms<MIN(q.period_end_ms,COALESCE(?10,q.period_end_ms))
        AND q.period_start_ms<MIN(s.paid_through_ms,COALESCE(s.ended_at_ms,s.paid_through_ms))
      ON CONFLICT DO NOTHING`)
      .bind(...values, snapshot.endedAtMs),
    linkCancellationRenewals(db, linked, values),
    cleanup,
  ];
}

function linkCancellationRenewals(db: D1Database, linked: string, values: readonly unknown[]) {
  return db
    .prepare(`INSERT INTO payment_cancellation_renewals
      (request_id,invoice_id,finalized_at_ms,paid_at_ms,recorded_at_ms)
      SELECT c.id,q.invoice_id,q.finalized_at_ms,q.paid_at_ms,?5
      FROM payment_invoice_observations q JOIN payment_cancellation_requests c
      ON c.subscription_id=?1 AND c.stripe_account_id=?3 AND c.livemode=?4 AND c.account_id=?6
        AND c.correlator=?7 AND c.customer_id=?8 AND c.price_id=?9 AND c.status<>'withdrawn'
      WHERE ${linked} AND q.billing_reason='subscription_cycle' AND q.amount_paid>0
        AND q.paid_at_ms >= c.accepted_at_ms - (c.accepted_at_ms%1000)
      ${mergeCancellationRenewalSql}`)
    .bind(...values);
}
