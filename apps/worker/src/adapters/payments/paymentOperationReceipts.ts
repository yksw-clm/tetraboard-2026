import type { CheckoutObservationScope } from "./checkoutObservation";

export function queueCheckoutSession(
  db: D1Database,
  sessionId: string,
  accountId: string,
  livemode: boolean,
  onlyAfterChange = false,
  attemptId: string | null = null,
) {
  return db
    .prepare(`INSERT INTO payment_checkout_sessions (session_id,stripe_account_id,livemode,attempt_id)
    SELECT ?1,?2,?3,?4 WHERE ${onlyAfterChange ? "changes()=1" : "1"}
    ON CONFLICT(session_id) DO UPDATE SET requested_gen=requested_gen+1,next_attempt_at_ms=0,
      attempt_id=COALESCE(attempt_id,excluded.attempt_id)
    WHERE stripe_account_id=?2 AND livemode=?3`)
    .bind(sessionId, accountId, Number(livemode), attemptId);
}

export function requestSubscriptionFromOperation(
  db: D1Database,
  id: string,
  now: number,
  onlyAfterChange: boolean,
  wake = true,
) {
  return db
    .prepare(`INSERT INTO payment_subscriptions (subscription_id,requested_gen,updated_at_ms)
    SELECT ?,1,? WHERE ${onlyAfterChange ? "changes()=1" : "1"}
    ON CONFLICT(subscription_id) DO UPDATE SET requested_gen=requested_gen+1,
      ${wake ? "next_attempt_at_ms=NULL," : ""} updated_at_ms=excluded.updated_at_ms`)
    .bind(id, now);
}

export function settleCheckoutReceipts(db: D1Database, id: string, now: number) {
  return db
    .prepare(`UPDATE payment_webhook_events SET processed_at_ms=?1
    WHERE checkout_session_id=?2 AND processed_at_ms IS NULL
      AND EXISTS(SELECT 1 FROM payment_checkout_sessions WHERE session_id=?2
        AND checked_at_ms IS NOT NULL AND requested_gen=reconciled_gen)
      AND (subscription_id IS NULL OR EXISTS(SELECT 1 FROM payment_subscriptions s
        WHERE s.subscription_id=payment_webhook_events.subscription_id AND s.requested_gen=s.reconciled_gen))`)
    .bind(now, id);
}

export function restrictObservedCheckout(
  scope: CheckoutObservationScope,
  subscriptionId: string,
  sessionId: string,
) {
  return scope.db
    .prepare(`UPDATE payment_subscriptions SET checkout_consent='unverified',member_until_ms=NULL
    WHERE subscription_id=?1 AND EXISTS(SELECT 1 FROM payment_checkout_sessions
      WHERE session_id=?2 AND subscription_id=?1 AND stripe_account_id=?3 AND livemode=?4
        AND status='complete' AND issue IS NOT NULL AND issue<>'unrelated'
        AND requested_gen=reconciled_gen)`)
    .bind(subscriptionId, sessionId, scope.accountId, Number(scope.livemode));
}
