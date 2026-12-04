import type { StripeSubscription, SubscriptionLease } from "@tetraboard/context-payments";

export async function restrictPaymentMembership(
  db: D1Database,
  id: string,
  lease: SubscriptionLease,
  subscription: StripeSubscription,
  nowMs: number,
) {
  const deleted =
    "EXISTS(SELECT 1 FROM deleted_accounts WHERE id=payment_subscriptions.account_id)";
  const ineligible = `?9 IN ('pending','unverified') OR ?1=0 OR ?2 IN ('unpaid', 'incomplete', 'incomplete_expired') OR ${deleted}`;
  const restricted = `${ineligible} OR ?3 IS NOT NULL OR ?4=1`;
  const result = await db
    .prepare(`UPDATE payment_subscriptions SET
      match_state=CASE WHEN ?1=0 THEN 'wrong_price' WHEN ${deleted} THEN 'deleted_account' ELSE match_state END,
      checkout_consent=CASE WHEN ?9 IN ('pending','unverified') THEN ?9 ELSE checkout_consent END,
      member_until_ms=CASE WHEN ${ineligible} THEN NULL ELSE MIN(
        member_until_ms, COALESCE(?3,member_until_ms),
        CASE WHEN ?4=1 THEN paid_through_ms ELSE member_until_ms END
      ) END,
      status=CASE WHEN ${restricted} THEN ?2 ELSE status END,
      ended_at_ms=CASE WHEN ${restricted} THEN ?3 ELSE ended_at_ms END,
      cancel_at_period_end=CASE WHEN ${restricted} THEN ?4 ELSE cancel_at_period_end END
      WHERE subscription_id=?5 AND lease_token=?6 AND lease_expires_at_ms>=?7 AND requested_gen=?8`)
    .bind(
      Number(subscription.hasPrice),
      subscription.status,
      subscription.endedAtMs,
      Number(subscription.cancelAtPeriodEnd),
      id,
      lease.token,
      nowMs,
      lease.generation,
      subscription.checkoutConsent ?? null,
    )
    .run();
  return result.meta.changes === 1;
}
