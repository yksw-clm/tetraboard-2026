import type { StripeSubscription, SubscriptionLease } from "@tetraboard/context-payments";
import { accountNotDeletedSql } from "../../db/deletionGuard";
import {
  contract,
  environment,
  leased,
  leaseKey,
  openBoundary,
  registered,
  type StripeScope,
} from "./paymentBadgeEvidence";

export function restrictBadgeHistory(
  scope: StripeScope,
  id: string,
  lease: SubscriptionLease,
  subscription: StripeSubscription,
  now: number,
) {
  const { db } = scope;
  const key = leaseKey(scope, id, lease, now);
  const restricted =
    (!subscription.hasPrice && !subscription.checkoutRetry) ||
    ["unpaid", "incomplete", "incomplete_expired"].includes(subscription.status) ||
    (!subscription.checkoutRetry && subscription.checkoutConsent === "unverified");
  const hard = `(?7=1 OR s.stripe_customer_id IS NOT NULL AND s.stripe_customer_id<>?10 OR EXISTS(
    SELECT 1 FROM payment_accounts owner WHERE owner.account_id=s.account_id AND owner.correlator IS NOT ?11))`;
  // The old aggregate can expire at a cancellation check while a timely renewal is still being
  // scanned. Only clip the witnessed grace at the confirmed cancellation or observation time.
  const cap = `MIN(COALESCE(?8,9223372036854775807),CASE
    WHEN ${hard} THEN ?6
    WHEN ?9=1 THEN MAX(COALESCE(s.paid_through_ms,?6),MIN(COALESCE(?12,?6),?6))
    ELSE 9223372036854775807 END)`;
  const stopped = `(${hard} OR ?8<=?6)`;
  const values = [
    ...key,
    Number(restricted),
    subscription.endedAtMs,
    Number(subscription.cancelAtPeriodEnd),
    subscription.stripeCustomerId,
    subscription.correlator,
    subscription.cancelRequestedAtMs ?? null,
  ] as const;
  return [
    db
      .prepare(`UPDATE payment_badge_history AS h SET
      denied_at_ms=CASE WHEN ${stopped} THEN COALESCE(h.denied_at_ms,MIN(?6,COALESCE(?8,?6))) ELSE h.denied_at_ms END,
      until_ms=MIN(h.until_ms,${cap}),
      grace_json=(SELECT json_group_array(json_object('startMs',json_extract(g.value,'$.startMs'),
        'endMs',MIN(json_extract(g.value,'$.endMs'),${cap})))
        FROM json_each(h.grace_json) g WHERE json_extract(g.value,'$.startMs')<${cap})
      FROM payment_subscriptions s
      WHERE h.stripe_account_id=?1 AND h.livemode=?2 AND h.subscription_id=?3
        AND s.subscription_id=?3 AND ${leased}
        AND ${registered} AND (${hard} OR ?8 IS NOT NULL OR ?9=1)`)
      .bind(...values),
    recordDeniedLegacyTerm(
      scope,
      "MIN(?6,COALESCE(?8,?6))",
      `${leased} AND ${stopped}`,
      values.slice(0, 11),
    ),
    clearDeniedBadgePermission(scope, id),
  ];
}

function clearDeniedBadgePermission(scope: StripeScope, id: string) {
  return scope.db
    .prepare(`UPDATE supporter_badge_visibility AS v
    SET interval_id=NULL,consent_version=NULL,selected_at_ms=NULL,revision=?4
    WHERE ${environment} AND v.interval_id IS NOT NULL AND EXISTS(
      SELECT 1 FROM payment_badge_history h WHERE h.stripe_account_id=?1 AND h.livemode=?2
      AND h.subscription_id=?3 AND h.account_id=v.account_id
      AND h.denied_at_ms IS NOT NULL AND h.interval_id=v.interval_id)`)
    .bind(scope.accountId, Number(scope.livemode), id, crypto.randomUUID());
}

export function stopBadgeHistory(
  scope: StripeScope,
  id: string,
  now: number,
  evidenceSql: string,
  ...evidenceArgs: unknown[]
) {
  return [
    scope.db
      .prepare(`UPDATE payment_badge_history SET
      denied_at_ms=COALESCE(denied_at_ms,?4),until_ms=MIN(until_ms,?4),grace_json='[]'
      WHERE ${contract} AND ${registered} AND (${evidenceSql})`)
      .bind(scope.accountId, Number(scope.livemode), id, now, ...evidenceArgs),
    recordDeniedLegacyTerm(scope, "?4", evidenceSql, [
      scope.accountId,
      Number(scope.livemode),
      id,
      now,
      ...evidenceArgs,
    ]),
    clearDeniedBadgePermission(scope, id),
  ];
}

// A legacy term with a confirmed stop can be proved from a later reactivation.
function recordDeniedLegacyTerm(
  scope: StripeScope,
  deniedAt: string,
  evidenceSql: string,
  values: readonly unknown[],
) {
  return scope.db
    .prepare(`INSERT INTO payment_badge_history
    (stripe_account_id,livemode,subscription_id,generation,account_id,stripe_customer_id,price_id,
      database_id,database_opened_at_ms,denied_at_ms,grace_json)
    SELECT ?1,?2,?3,s.reconciled_gen,s.account_id,s.stripe_customer_id,s.reconciled_price_id,
      b.database_id,b.opened_at_ms,${deniedAt},'[]'
    FROM payment_subscriptions s JOIN oauth_write_boundary b ON ${openBoundary}
    WHERE s.subscription_id=?3 AND ${registered} AND (${evidenceSql})
      AND s.account_id IS NOT NULL AND s.stripe_customer_id IS NOT NULL AND s.reconciled_price_id IS NOT NULL
      AND s.first_paid_at_ms IS NOT NULL AND ${accountNotDeletedSql("s.account_id")}
    ON CONFLICT DO NOTHING`)
    .bind(...values);
}
