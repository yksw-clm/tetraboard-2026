import { webhookSubscriptionId } from "@tetraboard/context-payments";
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
