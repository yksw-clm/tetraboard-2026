import type Stripe from "stripe";
import { claimCheckoutDispatch, finishDispatch, type CheckoutAttempt } from "./checkoutStore";
import { checkoutSessionId } from "./checkoutSessions";
import { queueCheckoutSession } from "./paymentOperationReceipts";
import type { SupporterConnection, SupporterIdentity } from "./supporterAccess";
import { queueDeletedSupporter } from "./supporterHandoff";
import { stripePaymentApiVersion } from "./stripe";
import { stripeReadResponse, stripeResource } from "./stripeReads";

export async function sendCheckout(
  connection: SupporterConnection,
  attempt: CheckoutAttempt,
  identity: SupporterIdentity,
) {
  const { db, stripe } = connection;
  const request: { apiVersion: string; params: Stripe.Checkout.SessionCreateParams } = JSON.parse(
    attempt.params_json,
  );
  if (request.apiVersion !== stripePaymentApiVersion) return null;
  const dispatch = await claimCheckoutDispatch(connection, attempt, identity);
  if (!dispatch) return null;
  // The absolute expires_at also bounds a request paused after it won the D1 write.
  let session: Stripe.Checkout.Session;
  try {
    session = stripeReadResponse(
      await stripe.checkout.sessions.create(request.params, {
        idempotencyKey: `checkout:${attempt.id}`,
      }),
      stripeResource,
    );
  } catch {
    await finishDispatch(db, dispatch, "unknown", null).run();
    return null;
  }
  if (!checkoutSessionId.test(session.id)) {
    await finishDispatch(db, dispatch, "invalid_response", null).run();
    return null;
  }
  await db.batch([
    finishDispatch(db, dispatch, "observed", session.id),
    queueCheckoutSession(
      db,
      session.id,
      connection.accountId,
      connection.livemode,
      false,
      attempt.id,
    ),
    ...queueDeletedSupporter(db, attempt.account_id, Date.now()),
    db
      .prepare(
        "UPDATE payment_checkout_attempts SET lease=NULL,lease_until_ms=0 WHERE id=? AND lease=?",
      )
      .bind(attempt.id, dispatch),
  ]);
  return session.id;
}
