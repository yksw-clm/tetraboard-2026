import type {
  BadgePaymentPeriod,
  StripeSubscription,
  SubscriptionLease,
} from "@tetraboard/context-payments";
import { accountNotDeletedSql } from "../../db/deletionGuard";
import type { MatchedStripeAccountBinding } from "./stripeAccountBinding";

export type StripeScope = Pick<MatchedStripeAccountBinding, "db" | "accountId" | "livemode">;

export const environment = `stripe_account_id=?1 AND livemode=?2`;
export const contract = `${environment} AND subscription_id=?3`;
export const registered = `EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?1 AND livemode=?2)`;
export const leased = `s.requested_gen=?4 AND s.lease_token=?5 AND s.lease_expires_at_ms>=?6`;
export const openBoundary = `b.id=1 AND b.phase='open' AND b.database_id IS NOT NULL AND b.opened_at_ms IS NOT NULL`;

export function leaseKey(scope: StripeScope, id: string, lease: SubscriptionLease, now: number) {
  return [scope.accountId, Number(scope.livemode), id, lease.generation, lease.token, now] as const;
}

export async function stageBadgePeriods(
  scope: StripeScope,
  id: string,
  lease: SubscriptionLease,
  subscription: StripeSubscription,
  scanId: string,
  periods: BadgePaymentPeriod[],
  now: number,
) {
  if (subscription.livemode !== scope.livemode || !subscription.correlator) return;
  await scope.db
    .prepare(`INSERT INTO payment_badge_periods
    (stripe_account_id,livemode,subscription_id,generation,scan_id,correlator,start_ms,end_ms,initial)
    SELECT ?1,?2,?3,?4,?7,?8,json_extract(p.value,'$.startMs'),
      json_extract(p.value,'$.endMs'),json_extract(p.value,'$.initial')
    FROM json_each(?9) p
    WHERE ${registered} AND EXISTS(SELECT 1 FROM payment_subscriptions s
      WHERE s.subscription_id=?3 AND ${leased} AND ${accountNotDeletedSql("s.account_id")})
      AND NOT EXISTS(SELECT 1 FROM payment_accounts a JOIN deleted_accounts d ON d.id=a.account_id
        WHERE a.correlator=?8)
      AND NOT EXISTS(SELECT 1 FROM payment_checkout_attempts a JOIN deleted_accounts d ON d.id=a.account_id
        WHERE a.stripe_account_id=?1 AND a.livemode=?2 AND a.correlator=?8)
    ON CONFLICT DO UPDATE SET initial=MAX(initial,excluded.initial)`)
    .bind(
      ...leaseKey(scope, id, lease, now),
      scanId,
      subscription.correlator,
      JSON.stringify(periods),
    )
    .run();
}

export async function purgePaymentReconciliationData(db: D1Database, beforeMs: number) {
  const [result] = await db.batch([
    db.prepare("DELETE FROM payment_webhook_events WHERE received_at_ms<?").bind(beforeMs),
    db.prepare(`DELETE FROM payment_invoice_observations AS o WHERE EXISTS(
        SELECT 1 FROM payment_subscriptions s WHERE s.subscription_id=o.subscription_id
          AND s.requested_gen>o.generation)`),
    db
      .prepare(`DELETE FROM payment_badge_periods AS o WHERE EXISTS(
        SELECT 1 FROM payment_subscriptions s WHERE s.subscription_id=o.subscription_id
          AND (s.requested_gen>o.generation OR s.reconciled_gen>=o.generation OR (
            (s.lease_expires_at_ms IS NULL OR s.lease_expires_at_ms<?1)
            AND NOT EXISTS(SELECT 1 FROM json_each(s.reconciliation_progress,'$.badgeScan.checkpoints')
              WHERE value=o.scan_id))))`)
      .bind(Date.now()),
  ]);
  return result.meta.changes;
}
