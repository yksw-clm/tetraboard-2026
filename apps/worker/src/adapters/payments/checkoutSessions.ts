import { stripeCheckoutSession, stripeReadResponse } from "./stripeReads";
import {
  readCheckoutObservation,
  saveCheckoutObservation,
  withoutCheckoutConsent,
} from "./checkoutObservation";
import {
  observeCheckoutResponse,
  requestOptions,
  type SessionRow,
  type WithdrawalCheckout,
} from "./checkoutSessionEvidence";
import { stripeObjectId } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import type { SupporterConnection } from "./supporterAccess";
import { createPaymentReconciler } from "./stripeAccountBinding";

export const checkoutSessionId = /^cs_(?:test|live)_[a-zA-Z0-9_]{1,240}$/;

export async function readCheckoutSession(
  connection: SupporterConnection,
  id: string,
  withdrawal?: WithdrawalCheckout,
) {
  const { stripe } = connection;
  const previous = await readCheckoutObservation(connection, id);
  if (!previous) return null;
  const stripeSession = stripeReadResponse(
    await stripe.checkout.sessions.retrieve(id, {}, requestOptions(withdrawal)),
    stripeCheckoutSession,
  );
  if (stripeSession.id !== id || stripeSession.livemode !== connection.livemode)
    return invalidateCheckoutResponse(connection, previous);
  const contradiction = observedCheckoutConflict(previous, stripeSession);
  if (contradiction) {
    const result = await saveCheckoutObservation(
      connection,
      previous,
      withoutCheckoutConsent(previous, contradiction),
      true,
    );
    if (!withdrawal && result?.needsSubscription && previous.subscription_id)
      await createPaymentReconciler(connection).reconcileSubscription(previous.subscription_id);
    return null;
  }
  const { attempt, appSession, evidence } = await observeCheckoutResponse(
    connection,
    previous,
    stripeSession,
    withdrawal,
  );
  if (!evidence) return null;
  const observation = await saveCheckoutObservation(connection, previous, evidence, appSession);
  const subscriptionId = observation?.observed.subscription_id;
  if (!withdrawal && observation?.needsSubscription && subscriptionId)
    await createPaymentReconciler(connection).reconcileSubscription(subscriptionId);
  return observation
    ? {
        stripeSession,
        attempt,
        accountId: observation.observed.account_id,
        appSession,
        verified: Boolean(observation.observed.verified),
        issue: observation.observed.issue,
      }
    : null;
}

function observedCheckoutConflict(before: SessionRow, session: Stripe.Checkout.Session) {
  if (!before.consent_offer_version) return null;
  if (
    session.status !== "complete" ||
    session.mode !== "subscription" ||
    stripeObjectId(session.subscription) !== before.subscription_id ||
    stripeObjectId(session.customer) !== before.customer_id ||
    session.metadata?.tb_attempt !== before.attempt_id ||
    session.client_reference_id !== before.correlator ||
    session.expires_at * 1000 !== before.expires_at_ms
  )
    return "ownership";
  return session.consent?.terms_of_service !== "accepted" ? "missing_stripe_terms" : null;
}

async function invalidateCheckoutResponse(connection: SupporterConnection, previous: SessionRow) {
  if (previous.subscription_id)
    await saveCheckoutObservation(
      connection,
      previous,
      withoutCheckoutConsent(previous),
      true,
      undefined,
      false,
    );
  return null;
}
