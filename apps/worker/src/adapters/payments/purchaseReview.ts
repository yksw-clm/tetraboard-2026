import { paymentWritesOpen, type SupporterEnvironment } from "./supporterAccess";
import type { MatchedStripeAccountBinding } from "./stripeAccountBinding";

type ReviewScope = Pick<MatchedStripeAccountBinding, "db" | "accountId" | "livemode">;

export function purchaseReviewPending(account: string) {
  return `EXISTS(SELECT 1 FROM payment_purchase_review_evidence e JOIN payment_stripe_accounts b
    ON b.id=1 AND e.stripe_account_id=b.account_id AND e.livemode=b.livemode
    WHERE e.account_id=${account} AND e.generation>COALESCE(
      (SELECT MAX(r.generation) FROM payment_purchase_review_resolutions r
        WHERE r.stripe_account_id=e.stripe_account_id AND r.livemode=e.livemode AND r.account_id=e.account_id),0))`;
}

export async function hasPurchaseReview(db: D1Database, accountId: string) {
  return Boolean(
    await db
      .prepare(`SELECT 1 WHERE ${purchaseReviewPending("?1")}`)
      .bind(accountId)
      .first(),
  );
}

export function recordDuplicateCheckout(scope: ReviewScope, attemptId: string, now: number) {
  // A later complete Session is independent of the Checkout slot and of the subscription status.
  return scope.db
    .prepare(`INSERT INTO payment_purchase_review_evidence
    (stripe_account_id,livemode,account_id,kind,reference,counterpart,observed_at_ms)
    SELECT a.stripe_account_id,a.livemode,a.account_id,'checkout_session',s.session_id,a.id,?4
    FROM payment_checkout_attempts a JOIN payment_checkout_sessions s ON s.attempt_id=a.id
      AND s.stripe_account_id=a.stripe_account_id AND s.livemode=a.livemode AND s.account_id=a.account_id
    WHERE a.id=?1 AND a.stripe_account_id=?2 AND a.livemode=?3 AND s.status='complete'
      AND s.verified=1 AND s.subscription_id IS NOT NULL AND EXISTS(
        SELECT 1 FROM payment_checkout_sessions other WHERE other.attempt_id=a.id AND other.account_id=a.account_id
          AND other.stripe_account_id=a.stripe_account_id AND other.livemode=a.livemode AND other.status='complete'
          AND other.verified=1 AND other.subscription_id IS NOT NULL AND other.session_id<>s.session_id)
    ON CONFLICT DO NOTHING`)
    .bind(attemptId, scope.accountId, Number(scope.livemode), now);
}

export const overlappingPaidContractsSql = `
  a.match_state IN ('matched','deleted_account') AND b.match_state IN ('matched','deleted_account')
  AND a.first_paid_at_ms IS NOT NULL AND b.first_paid_at_ms IS NOT NULL
  AND a.first_paid_at_ms<MIN(b.paid_through_ms,COALESCE(b.ended_at_ms,b.paid_through_ms))
  AND b.first_paid_at_ms<MIN(a.paid_through_ms,COALESCE(a.ended_at_ms,a.paid_through_ms))`;

export function recordDuplicateContracts(scope: ReviewScope, subscription: string, now: number) {
  return scope.db
    .prepare(`INSERT INTO payment_purchase_review_evidence
    (stripe_account_id,livemode,account_id,kind,reference,counterpart,observed_at_ms)
    SELECT ?2,?3,a.account_id,'paid_contracts',MIN(a.subscription_id,b.subscription_id),
      MAX(a.subscription_id,b.subscription_id),?4
    FROM payment_subscriptions a JOIN payment_subscriptions b ON a.account_id=b.account_id AND a.subscription_id<>b.subscription_id
    WHERE a.subscription_id=?1 AND ${overlappingPaidContractsSql}
    ON CONFLICT DO NOTHING`)
    .bind(subscription, scope.accountId, Number(scope.livemode), now);
}

export async function readPurchaseReview(scope: ReviewScope, accountId: string, after: number) {
  const { db, livemode } = scope;
  const key = [scope.accountId, Number(livemode), accountId] as const;
  const [status, evidence] = await db.batch<{ generation: number; resolvedGeneration?: number }>([
    db
      .prepare(`SELECT MAX(e.generation) AS generation, COALESCE((
      SELECT MAX(generation) FROM payment_purchase_review_resolutions
      WHERE stripe_account_id=?1 AND livemode=?2 AND account_id=?3),0) AS resolvedGeneration
      FROM payment_purchase_review_evidence e WHERE stripe_account_id=?1 AND livemode=?2 AND account_id=?3`)
      .bind(...key),
    db
      .prepare(`SELECT generation,kind,reference,counterpart,observed_at_ms AS observedAtMs
      FROM payment_purchase_review_evidence WHERE stripe_account_id=?1 AND livemode=?2 AND account_id=?3 AND generation>?4
      ORDER BY generation LIMIT 101`)
      .bind(...key, after),
  ]);
  return {
    ...status.results[0],
    evidence: evidence.results.slice(0, 100),
    nextAfter: evidence.results.length > 100 ? evidence.results[99].generation : null,
  };
}

export async function resolvePurchaseReview(
  scope: ReviewScope & { env: SupporterEnvironment },
  accountId: string,
  generation: number,
  reviewer: string,
) {
  const result = await scope.db
    .prepare(`INSERT INTO payment_purchase_review_resolutions
    (stripe_account_id,livemode,account_id,generation,resolved_by,resolved_at_ms)
    SELECT ?1,?2,?3,?4,?5,?6 WHERE ?4=(SELECT MAX(generation) FROM payment_purchase_review_evidence
      WHERE stripe_account_id=?1 AND livemode=?2 AND account_id=?3)
    AND ${paymentWritesOpen(scope.env)} AND EXISTS(
      SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?1 AND livemode=?2)
    ON CONFLICT DO NOTHING`)
    .bind(scope.accountId, Number(scope.livemode), accountId, generation, reviewer, Date.now())
    .run();
  return result.meta.changes === 1;
}
