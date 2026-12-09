import { stripeObjectId, webhookSubscriptionId } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { newOAuthWritesOpen, restoredDatabaseWritesOpen } from "../account/oauthWriteBoundary";
import { checkoutSessionId } from "./checkoutSessions";
import { queueCheckoutSession, requestSubscriptionFromOperation } from "./paymentOperationReceipts";
import { queueWithdrawalRefund, refundEventCharge } from "./withdrawalWebhook";
import { recordWithdrawalDeletion } from "./withdrawalDeletionEvidence";

type WebhookScope = {
  db: D1Database;
  stripeAccountId: string;
  livemode: boolean;
  databaseId: string | undefined;
};

export async function recordStripeWebhook(scope: WebhookScope, event: Stripe.Event) {
  const { db, stripeAccountId, databaseId, livemode } = scope;
  const now = Date.now();
  const id = stripeObjectId(event.data.object);
  const sessionId =
    (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") &&
    id &&
    checkoutSessionId.test(id)
      ? id
      : null;
  const subscriptionId = webhookSubscriptionId(event.type, event.data.object);
  const refundCharge = refundEventCharge(event);
  const boundary = `(${newOAuthWritesOpen(databaseId)} OR ${restoredDatabaseWritesOpen(databaseId)})
    AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?1 AND livemode=?2)`;
  const values = [stripeAccountId, Number(livemode)] as const;
  const statements = [
    db.prepare(`SELECT 1 WHERE ${boundary}`).bind(...values),
    db
      .prepare(`INSERT OR IGNORE INTO payment_webhook_events
      (event_id,event_type,subscription_id,received_at_ms,processed_at_ms,checkout_session_id)
      SELECT ?3,?4,?5,?6,?7,?8 WHERE ${boundary}`)
      .bind(
        ...values,
        event.id,
        event.type,
        subscriptionId,
        now,
        subscriptionId || sessionId ? null : now,
        sessionId,
      ),
  ];
  if (subscriptionId)
    statements.push(
      requestSubscriptionFromOperation(db, subscriptionId, now, true, Boolean(sessionId)),
    );
  if (sessionId)
    statements.push(queueCheckoutSession(db, sessionId, stripeAccountId, livemode, true));
  if (subscriptionId && event.type === "invoice.paid")
    statements.push(
      db
        .prepare(`UPDATE payment_cancellation_requests SET renewal_gen=renewal_gen+1,
      renewal_checked_at_ms=NULL,renewal_scan_after=NULL,next_attempt_at_ms=0
      WHERE subscription_id=? AND first_reflected_at_ms IS NOT NULL AND changes()=1`)
        .bind(subscriptionId),
    );
  if (refundCharge) statements.push(queueWithdrawalRefund(scope, refundCharge, now));
  statements.push(...recordWithdrawalDeletion(scope, event, now));
  const [allowed, receipt] = await db.batch(statements);
  return {
    allowed: allowed.results.length === 1,
    inserted: receipt.meta.changes === 1,
    sessionId,
    subscriptionId,
    refundCharge,
  };
}
