import {
  isCorrelator,
  stripeObjectId,
  type CheckoutConsent,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import { createPaymentCorrelator } from "./correlator";
import type { PaymentConfig } from "./config";

type CheckoutScope = {
  db: D1Database;
  stripe: Stripe;
  accountId: string;
  livemode: boolean;
  config: PaymentConfig;
};

type CheckoutDecision = { checkoutConsent: CheckoutConsent; priceId?: string };
type AttemptEvidence = {
  id: string;
  account_id: string;
  correlator: string;
  offer_version: string;
  transfer_version: string | null;
  confirmation_hash: string;
  accepted_at_ms: number;
  first_sent_at_ms: number;
  expires_at_ms: number;
  customer_id: string | null;
  price_id: string;
};

const unverified: CheckoutDecision = { checkoutConsent: "unverified" };
const legacy: CheckoutDecision = { checkoutConsent: "legacy" };
const pending: CheckoutDecision = { checkoutConsent: "pending" };

export async function subscriptionCheckoutEntitlement(
  scope: CheckoutScope,
  subscription: Stripe.Subscription,
  budget: ReconciliationBudget,
): Promise<CheckoutDecision> {
  const { db } = scope;
  const local = await db
    .prepare("SELECT checkout_consent FROM payment_subscriptions WHERE subscription_id=?")
    .bind(subscription.id)
    .first<CheckoutConsent>("checkout_consent");
  const marked = Boolean(
    subscription.metadata.tb_attempt ||
    subscription.metadata.tb_offer_version ||
    local === "accepted" ||
    local === "unverified",
  );
  const related = await relatedCheckoutSessions(scope, subscription.id);
  const known = marked || related.length > 0;
  if (!known && !isCorrelator(subscription.metadata.tb_ref)) return legacy;
  if (!known && local === "legacy" && !(await hasPossibleCheckout(scope, subscription)))
    return legacy;
  if (related.length > 1) return unverified;
  const cached = related[0];
  try {
    if (cached) {
      const stored = await recordedCheckoutAttempt(scope, cached.attempt_id);
      if (
        stored &&
        cached.status === "complete" &&
        cached.terms_consent === "accepted" &&
        cached.verified === 1 &&
        cached.issue === null &&
        cached.customer_id === stripeObjectId(subscription.customer) &&
        cached.account_id === stored.account_id &&
        cached.price_id === stored.price_id &&
        (await matchesSubscription(scope, subscription, stored))
      )
        return { checkoutConsent: "accepted", priceId: stored.price_id };
      // Read the Session again even when its notice never made it to the Worker.
      return await checkCheckoutSession(scope, subscription, cached.session_id, budget);
    }
    const found = await searchSubscriptionCheckout(scope, subscription, budget);
    if (found === "ambiguous") return known ? unverified : pending;
    if (found) return await checkCheckoutSession(scope, subscription, found, budget);
    if (known) return unverified;
    return (await hasPossibleCheckout(scope, subscription)) ? pending : legacy;
  } catch {
    return known ? unverified : pending;
  }
}

function recordedCheckoutAttempt(scope: CheckoutScope, id: string | null | undefined) {
  if (!id) return null;
  return scope.db
    .prepare(`SELECT id,account_id,correlator,offer_version,transfer_version,confirmation_hash,
    accepted_at_ms,first_sent_at_ms,expires_at_ms,customer_id,price_id
    FROM payment_checkout_attempts WHERE id=? AND stripe_account_id=? AND livemode=? AND origin=?
      AND first_sent_at_ms IS NOT NULL AND accepted_at_ms<=first_sent_at_ms
      AND first_sent_at_ms<expires_at_ms AND offer_version<>''
      AND (offer_version<>'sandbox-2026-12-03-v1' OR transfer_version='sandbox-stripe-2026-12-03-v1')`)
    .bind(id, scope.accountId, Number(scope.livemode), scope.config.appOrigin)
    .first<AttemptEvidence>();
}

async function relatedCheckoutSessions(scope: CheckoutScope, id: string) {
  const { results } = await scope.db
    .prepare(`SELECT session_id,attempt_id,status,terms_consent,
    verified,issue,customer_id,account_id,price_id FROM payment_checkout_sessions
    WHERE stripe_account_id=? AND livemode=? AND subscription_id=?
      AND (attempt_id IS NOT NULL OR correlator IS NOT NULL OR issue IN ('missing_confirmation','missing_stripe_terms')) LIMIT 2`)
    .bind(scope.accountId, Number(scope.livemode), id)
    .all<{
      session_id: string;
      attempt_id: string | null;
      status: string | null;
      terms_consent: string | null;
      verified: number;
      issue: string | null;
      customer_id: string | null;
      account_id: string | null;
      price_id: string | null;
    }>();
  return results;
}

async function matchesSubscription(
  scope: CheckoutScope,
  subscription: Stripe.Subscription,
  attempt: AttemptEvidence,
) {
  const [item] = subscription.items.data;
  const customer = stripeObjectId(subscription.customer);
  const { tb_attempt, tb_offer_version, tb_ref } = subscription.metadata;
  if (
    subscription.livemode !== scope.livemode ||
    !customer ||
    !(tb_attempt || tb_offer_version
      ? tb_attempt === attempt.id && tb_offer_version === attempt.offer_version
      : true) ||
    tb_ref !== attempt.correlator ||
    (attempt.customer_id !== null && attempt.customer_id !== customer) ||
    attempt.confirmation_hash.length !== 64 ||
    subscription.items.has_more ||
    subscription.items.data.length !== 1 ||
    item?.quantity !== 1 ||
    item?.price.id !== attempt.price_id ||
    (await createPaymentCorrelator(scope.config.correlationSecret)(attempt.account_id)) !==
      attempt.correlator
  )
    return false;
  return !(await scope.db
    .prepare(`SELECT 1 FROM payment_accounts WHERE
    (stripe_customer_id=?1 AND account_id<>?2) OR (account_id=?2 AND correlator<>?3) LIMIT 1`)
    .bind(customer, attempt.account_id, attempt.correlator)
    .first());
}

async function searchSubscriptionCheckout(
  scope: CheckoutScope,
  subscription: Stripe.Subscription,
  budget: ReconciliationBudget,
) {
  let after: string | undefined;
  let found: string | null = null;
  do {
    const page: Stripe.ApiList<Stripe.Checkout.Session> = await budgetedStripeRequest(
      budget,
      (options) =>
        scope.stripe.checkout.sessions.list(
          { subscription: subscription.id, limit: 100, starting_after: after },
          options,
        ),
    );
    for (const session of page.data) {
      if (
        stripeObjectId(session.subscription) !== subscription.id ||
        session.livemode !== scope.livemode
      )
        return "ambiguous";
      if (!session.metadata?.tb_attempt && !isCorrelator(session.client_reference_id)) continue;
      if (found && found !== session.id) return "ambiguous";
      found = session.id;
    }
    after = page.has_more ? page.data.at(-1)?.id : undefined;
    if (page.has_more && !after) return "ambiguous";
  } while (after);
  return found;
}

async function hasPossibleCheckout(scope: CheckoutScope, subscription: Stripe.Subscription) {
  const time = Number.isSafeInteger(subscription.created) ? subscription.created * 1000 : null;
  return Boolean(
    await scope.db
      .prepare(`SELECT 1 FROM payment_checkout_attempts
    WHERE stripe_account_id=? AND livemode=? AND correlator=? AND first_sent_at_ms IS NOT NULL
      AND (?4 IS NULL OR (accepted_at_ms<=?4+300000 AND expires_at_ms>=?4-300000)) LIMIT 1`)
      .bind(scope.accountId, Number(scope.livemode), subscription.metadata.tb_ref, time)
      .first(),
  );
}

async function checkCheckoutSession(
  scope: CheckoutScope,
  subscription: Stripe.Subscription,
  sessionId: string,
  budget: ReconciliationBudget,
): Promise<CheckoutDecision> {
  const session = await budgetedStripeRequest(budget, (options) =>
    scope.stripe.checkout.sessions.retrieve(sessionId, {}, options),
  );
  if (
    session.id !== sessionId ||
    session.livemode !== scope.livemode ||
    session.mode !== "subscription" ||
    session.status !== "complete" ||
    stripeObjectId(session.subscription) !== subscription.id ||
    stripeObjectId(session.customer) !== stripeObjectId(subscription.customer)
  )
    return unverified;
  const attempt = await recordedCheckoutAttempt(scope, session.metadata?.tb_attempt);
  if (
    !attempt ||
    session.client_reference_id !== attempt.correlator ||
    session.expires_at * 1000 !== attempt.expires_at_ms ||
    !(await matchesSubscription(scope, subscription, attempt))
  )
    return unverified;
  const items = await budgetedStripeRequest(budget, (options) =>
    scope.stripe.checkout.sessions.listLineItems(sessionId, { limit: 2 }, options),
  );
  if (
    items.has_more ||
    items.data.length !== 1 ||
    items.data[0].price?.id !== attempt.price_id ||
    items.data[0].quantity !== 1
  )
    return unverified;
  return {
    checkoutConsent: session.consent?.terms_of_service === "accepted" ? "accepted" : "unverified",
    priceId: attempt.price_id,
  };
}
