import type { MatchedStripeAccountBinding } from "./stripeAccountBinding";
import { webhookSubscriptionId, type WebhookReceipt } from "@tetraboard/context-payments";
import type Stripe from "stripe";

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
) {
  return db
    .prepare(`INSERT INTO payment_subscriptions (subscription_id,requested_gen,updated_at_ms)
    SELECT ?,1,? WHERE ${onlyAfterChange ? "changes()=1" : "1"}
    ON CONFLICT(subscription_id) DO UPDATE SET requested_gen=requested_gen+1,
      next_attempt_at_ms=NULL, updated_at_ms=excluded.updated_at_ms`)
    .bind(id, now);
}

export async function recordCheckoutWebhook(
  db: D1Database,
  event: Stripe.Event,
  sessionId: string,
  accountId: string,
) {
  const now = Date.now();
  const subscriptionId = webhookSubscriptionId(event.type, event.data.object);
  const statements = [
    db
      .prepare(`INSERT OR IGNORE INTO payment_webhook_events
      (event_id,event_type,subscription_id,received_at_ms,checkout_session_id) VALUES (?,?,?,?,?)`)
      .bind(event.id, event.type, subscriptionId, now, sessionId),
  ];
  if (subscriptionId)
    statements.push(requestSubscriptionFromOperation(db, subscriptionId, now, true));
  statements.push(queueCheckoutSession(db, sessionId, accountId, event.livemode, true));
  const [receipt] = await db.batch(statements);
  return { inserted: receipt.meta.changes === 1, subscriptionId };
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

export async function recordPaymentWebhook(
  db: D1Database,
  { eventId, eventType, subscriptionId, receivedAtMs }: WebhookReceipt,
) {
  const receipt = db
    .prepare(`INSERT OR IGNORE INTO payment_webhook_events
        (event_id,event_type,subscription_id,received_at_ms,processed_at_ms)
        VALUES (?,?,?,?,?)`)
    .bind(eventId, eventType, subscriptionId, receivedAtMs, subscriptionId ? null : receivedAtMs);
  const statements = [receipt];
  // changes() は同じ batch 内の受付 INSERT の結果です。
  if (subscriptionId)
    statements.push(
      db
        .prepare(`INSERT INTO payment_subscriptions (subscription_id,requested_gen,updated_at_ms)
          SELECT ?,1,? WHERE changes()=1
          ON CONFLICT(subscription_id) DO UPDATE SET
            requested_gen=requested_gen+1, updated_at_ms=excluded.updated_at_ms`)
        .bind(subscriptionId, receivedAtMs),
    );
  if (subscriptionId && eventType === "invoice.paid")
    statements.push(
      db
        .prepare(`UPDATE payment_cancellation_requests SET renewal_gen=renewal_gen+1,
        renewal_checked_at_ms=NULL,renewal_scan_after=NULL,next_attempt_at_ms=0
        WHERE subscription_id=? AND first_reflected_at_ms IS NOT NULL AND changes()=1`)
        .bind(subscriptionId),
    );
  const [inserted] = await db.batch(statements);
  return inserted.meta.changes === 1;
}

export function restrictObservedCheckout(
  scope: MatchedStripeAccountBinding,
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
