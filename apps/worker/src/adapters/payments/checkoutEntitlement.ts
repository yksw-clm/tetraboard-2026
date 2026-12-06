import {
  isCorrelator,
  stripeObjectId,
  PaymentReconciliationError,
  type CheckoutConsent,
  type SubscriptionLease,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import {
  nextPageAfter,
  stripeCheckoutLine,
  stripeCheckoutSession,
  stripePage,
  stripeSubscriptionCheckout,
} from "./stripeReads";
import {
  readCheckoutObservation,
  saveCheckoutObservation,
  withoutCheckoutConsent,
  type CheckoutSessionEvidence,
} from "./checkoutObservation";
import {
  matchesCheckoutSubscription,
  recordedCheckoutAttempt,
  type CheckoutScope,
} from "./checkoutAttemptEvidence";

type CheckoutDecision = {
  checkoutConsent: CheckoutConsent;
  priceId?: string;
  checkoutRetry?: boolean;
};
const unverified: CheckoutDecision = { checkoutConsent: "unverified" };
const legacy: CheckoutDecision = { checkoutConsent: "legacy" };
const pending: CheckoutDecision = { checkoutConsent: "pending" };

export async function subscriptionCheckoutEntitlement(
  scope: CheckoutScope,
  subscription: Stripe.Subscription,
  budget: ReconciliationBudget,
  lease: SubscriptionLease,
): Promise<CheckoutDecision> {
  const local = await scope.db
    .prepare("SELECT checkout_consent FROM payment_subscriptions WHERE subscription_id=?")
    .bind(subscription.id)
    .first<CheckoutConsent>("checkout_consent");
  const related = await relatedCheckoutSessions(scope, subscription.id);
  const known =
    related.length > 0 ||
    Boolean(
      subscription.metadata.tb_attempt ||
      subscription.metadata.tb_offer_version ||
      local === "accepted" ||
      local === "unverified",
    );
  if (!known && !isCorrelator(subscription.metadata.tb_ref)) return legacy;
  if (!known && local === "legacy" && !(await hasPossibleCheckout(scope, subscription)))
    return legacy;
  if (related.length > 1) return unverified;
  let sessionId = related[0]?.session_id;
  if (!sessionId) {
    let found: string | null;
    try {
      found = await searchSubscriptionCheckout(scope, subscription, budget);
    } catch {
      return { ...(known ? unverified : pending), checkoutRetry: true };
    }
    if (found === "ambiguous") return known ? unverified : pending;
    if (!found)
      return known
        ? unverified
        : (await hasPossibleCheckout(scope, subscription))
          ? pending
          : legacy;
    sessionId = found;
  }
  return reconcileCheckoutProof(scope, subscription, sessionId, budget, lease);
}

type Observation = Awaited<ReturnType<typeof readCheckoutObservation>>;

async function cachedCheckoutProof(
  scope: CheckoutScope,
  subscription: Stripe.Subscription,
  cached: Observation,
) {
  if (
    !cached ||
    cached.status !== "complete" ||
    cached.terms_consent !== "accepted" ||
    cached.verified !== 1 ||
    cached.issue !== null ||
    cached.subscription_id !== subscription.id ||
    cached.customer_id !== stripeObjectId(subscription.customer)
  )
    return null;
  const stored = await recordedCheckoutAttempt(scope, cached.attempt_id);
  if (
    !stored ||
    cached.consent_offer_version !== stored.offer_version ||
    cached.correlator !== stored.correlator ||
    cached.account_id !== stored.account_id ||
    cached.price_id !== stored.price_id ||
    cached.expires_at_ms !== stored.expires_at_ms ||
    !(await matchesCheckoutSubscription(scope, subscription, stored))
  )
    return null;
  return { checkoutConsent: "accepted", priceId: stored.price_id } as const;
}

async function reconcileCheckoutProof(
  scope: CheckoutScope,
  subscription: Stripe.Subscription,
  sessionId: string,
  budget: ReconciliationBudget,
  lease: SubscriptionLease,
): Promise<CheckoutDecision> {
  const before = await readCheckoutObservation(scope, sessionId);
  if (before?.subscription_id && before.subscription_id !== subscription.id) return unverified;
  const cached = await cachedCheckoutProof(scope, subscription, before);
  let evidence: CheckoutSessionEvidence | null;
  let retry = false;
  try {
    evidence = await checkCheckoutSession(scope, subscription, sessionId, budget);
  } catch (error) {
    retry = !(error instanceof PaymentReconciliationError && error.kind === "missing");
    if (retry && cached) return { ...cached, checkoutRetry: true };
    // The current Subscription can itself disprove the previous positive match.
    if (retry && !before?.consent_offer_version) return { ...unverified, checkoutRetry: true };
    evidence = null;
  }
  if (!evidence && before?.subscription_id === subscription.id)
    evidence = withoutCheckoutConsent(before);
  if (!evidence) return unverified;
  const saved = await saveCheckoutObservation(
    scope,
    before,
    evidence,
    true,
    { subscriptionId: subscription.id, lease },
    !retry,
  );
  if (!saved) throw new Error("Checkout observation changed during reconciliation");
  const { observed } = saved;
  return {
    checkoutConsent: observed.verified === 1 && observed.issue === null ? "accepted" : "unverified",
    checkoutRetry: retry,
    priceId:
      observed.verified === 1 || observed.issue === "missing_stripe_terms"
        ? (observed.price_id ?? undefined)
        : undefined,
  };
}

async function relatedCheckoutSessions(scope: CheckoutScope, id: string) {
  const { results } = await scope.db
    .prepare(`SELECT session_id FROM payment_checkout_sessions
    WHERE stripe_account_id=? AND livemode=? AND subscription_id=?
      AND (attempt_id IS NOT NULL OR correlator IS NOT NULL OR issue IN ('missing_confirmation','missing_stripe_terms')) LIMIT 2`)
    .bind(scope.accountId, Number(scope.livemode), id)
    .all<{ session_id: string }>();
  return results;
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
      stripePage(stripeSubscriptionCheckout),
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
    after = nextPageAfter(page) ?? undefined;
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
): Promise<CheckoutSessionEvidence | null> {
  const session = await budgetedStripeRequest(
    budget,
    (options) => scope.stripe.checkout.sessions.retrieve(sessionId, {}, options),
    stripeCheckoutSession,
    true,
  );
  if (
    session.id !== sessionId ||
    session.livemode !== scope.livemode ||
    session.mode !== "subscription" ||
    session.status !== "complete" ||
    stripeObjectId(session.subscription) !== subscription.id ||
    stripeObjectId(session.customer) !== stripeObjectId(subscription.customer)
  )
    return null;
  const attempt = await recordedCheckoutAttempt(scope, session.metadata?.tb_attempt);
  const base = observedSession(subscription.id, session, attempt?.id ?? null);
  if (
    !attempt ||
    session.client_reference_id !== attempt.correlator ||
    session.expires_at * 1000 !== attempt.expires_at_ms ||
    !(await matchesCheckoutSubscription(scope, subscription, attempt))
  )
    return base;
  const accepted = session.consent?.terms_of_service === "accepted";
  if (!accepted)
    return {
      ...base,
      account_id: attempt.account_id,
      price_id: attempt.price_id,
      issue: "missing_stripe_terms",
    };
  const items = await budgetedStripeRequest(
    budget,
    (options) => scope.stripe.checkout.sessions.listLineItems(sessionId, { limit: 2 }, options),
    stripePage(stripeCheckoutLine),
    true,
  );
  if (
    items.has_more ||
    items.data.length !== 1 ||
    items.data[0].price?.id !== attempt.price_id ||
    items.data[0].quantity !== 1
  )
    return base;
  return {
    ...base,
    account_id: attempt.account_id,
    price_id: attempt.price_id,
    verified: 1,
    issue: null,
    consent_offer_version: attempt.offer_version,
  };
}

function observedSession(
  subscriptionId: string,
  session: Stripe.Checkout.Session,
  attemptId: string | null,
): CheckoutSessionEvidence {
  return {
    session_id: session.id,
    attempt_id: attemptId,
    account_id: null,
    correlator: isCorrelator(session.client_reference_id) ? session.client_reference_id : null,
    customer_id: stripeObjectId(session.customer),
    subscription_id: subscriptionId,
    price_id: null,
    status: "complete",
    expires_at_ms: session.expires_at * 1000,
    terms_consent: session.consent?.terms_of_service ?? null,
    verified: 0,
    issue: attemptId ? "ownership" : "missing_confirmation",
    consent_offer_version: null,
  };
}
