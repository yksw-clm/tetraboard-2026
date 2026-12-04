import { stripeReadResponse, stripeSubscription } from "./stripeReads";
import { checkoutLinePrice } from "./checkoutParameters";
import { readCheckoutObservation } from "./checkoutObservation";
import { matchesCheckoutSubscription, recordedCheckoutAttempt } from "./checkoutAttemptEvidence";
import {
  requireReconciliationBudget,
  type ReconciliationBudget,
  stripeObjectId,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { checkoutAttempt, type CheckoutAttempt } from "./checkoutStore";
import { D1PaymentAccounts } from "./paymentAccounts";
import { createPaymentCorrelator } from "./correlator";
import {
  isSupporterSubscription,
  readPaymentOwner,
  stripeCustomer,
  type SupporterConnection,
} from "./supporterAccess";
const attemptIdPattern = /^[0-9a-f-]{36}$/;
const correlatorPattern = /^v1_[a-zA-Z0-9_-]{43}$/;

export type SessionRow = NonNullable<Awaited<ReturnType<typeof readCheckoutObservation>>>;
async function findLegacyAccount(
  connection: SupporterConnection,
  id: string,
  correlator: string,
  previous: SessionRow,
) {
  if (
    previous.account_id &&
    correlator ===
      (await createPaymentCorrelator(connection.config.correlationSecret)(previous.account_id))
  )
    return { accountId: previous.account_id };
  const accounts = new D1PaymentAccounts(connection.db, connection.config.correlationSecret);
  const mapped = await accounts.find(correlator);
  if (mapped) return { accountId: mapped.id };
  const { account, nextAfter } = await accounts.scan(correlator, previous.owner_scan_after, 500);
  if (account || !nextAfter) return { accountId: account?.id ?? null };
  await connection.db
    .prepare(`UPDATE payment_checkout_sessions SET owner_scan_after=?1
    WHERE session_id=?2 AND requested_gen=?3 AND owner_scan_after IS ?4 AND observation_revision=?5`)
    .bind(
      nextAfter,
      id,
      previous.requested_gen,
      previous.owner_scan_after,
      previous.observation_revision,
    )
    .run();
  return null;
}

function matchesAttempt(
  connection: SupporterConnection,
  attempt: CheckoutAttempt,
  session: Stripe.Checkout.Session,
) {
  return (
    attempt.stripe_account_id === connection.accountId &&
    attempt.livemode === Number(connection.livemode) &&
    session.client_reference_id === attempt.correlator &&
    attempt.id === session.metadata?.tb_attempt
  );
}

export type WithdrawalCheckout = { accountId: string; budget: ReconciliationBudget };

export function requestOptions(withdrawal?: WithdrawalCheckout) {
  return withdrawal
    ? { timeout: Math.min(10_000, requireReconciliationBudget(withdrawal.budget)) }
    : {};
}

export async function observeCheckoutResponse(
  connection: SupporterConnection,
  previous: SessionRow,
  stripeSession: Stripe.Checkout.Session,
  withdrawal?: WithdrawalCheckout,
) {
  const { db } = connection;
  const id = stripeSession.id;
  const correlator = stripeSession.client_reference_id;
  const rawAttempt = stripeSession.metadata?.tb_attempt;
  const attemptId = rawAttempt && attemptIdPattern.test(rawAttempt) ? rawAttempt : null;
  const attempt = attemptId ? await checkoutAttempt(db, attemptId) : null;
  const status = stripeSession.status;
  const appSession = Boolean((correlator && correlatorPattern.test(correlator)) || attemptId);
  const owner = await resolveSessionOwner(connection, previous, stripeSession, attempt, withdrawal);
  if (!owner) return { attempt, appSession, evidence: null };
  const { accountId, hasAttempt } = owner;

  const { verified, priceId, issue } =
    appSession && correlator && stripeSession.mode === "subscription"
      ? await inspectCheckoutSession(
          connection,
          stripeSession,
          {
            accountId,
            attempt,
            correlator,
            hasAttempt,
          },
          withdrawal,
          previous.verified === 1 ? previous.price_id : null,
        )
      : { verified: false, priceId: null, issue: appSession ? "ownership" : "unrelated" };
  const consentOffer =
    status === "complete" && verified && !issue ? (attempt?.offer_version ?? null) : null;
  return {
    attempt,
    appSession,
    evidence: {
      session_id: id,
      attempt_id: attemptId,
      account_id: accountId,
      correlator: correlator && correlatorPattern.test(correlator) ? correlator : null,
      customer_id: stripeObjectId(stripeSession.customer),
      subscription_id: stripeObjectId(stripeSession.subscription),
      price_id: priceId,
      status,
      expires_at_ms: stripeSession.expires_at * 1000,
      terms_consent: stripeSession.consent?.terms_of_service ?? null,
      verified: Number(verified),
      issue,
      consent_offer_version: consentOffer,
    },
  };
}

async function resolveSessionOwner(
  connection: SupporterConnection,
  previous: SessionRow,
  session: Stripe.Checkout.Session,
  attempt: CheckoutAttempt | null,
  withdrawal?: WithdrawalCheckout,
) {
  const correlator = session.client_reference_id;
  const rawAttempt = session.metadata?.tb_attempt;
  let accountId: string | null = null;
  const hasAttempt =
    attempt !== null &&
    matchesAttempt(connection, attempt, session) &&
    (!withdrawal ||
      (attempt.origin === connection.env.APP_ORIGIN && attempt.first_sent_at_ms !== null));
  const attemptOwner =
    hasAttempt &&
    correlator ===
      (await createPaymentCorrelator(connection.config.correlationSecret)(attempt.account_id));
  if (
    correlator &&
    correlatorPattern.test(correlator) &&
    (!attempt || attemptOwner) &&
    (!withdrawal || !rawAttempt || attempt !== null)
  ) {
    const owner = attemptOwner
      ? { accountId: attempt.account_id }
      : withdrawal
        ? {
            accountId:
              correlator ===
              (await createPaymentCorrelator(connection.config.correlationSecret)(
                withdrawal.accountId,
              ))
                ? withdrawal.accountId
                : null,
          }
        : await findLegacyAccount(connection, session.id, correlator, previous);
    if (!owner) return null;
    accountId = owner.accountId;
  }
  return { accountId, hasAttempt };
}

type SessionOwner = {
  accountId: string | null;
  attempt: CheckoutAttempt | null;
  correlator: string;
  hasAttempt: boolean;
};

async function inspectCheckoutSession(
  connection: SupporterConnection,
  session: Stripe.Checkout.Session,
  owner: SessionOwner,
  withdrawal?: WithdrawalCheckout,
  knownPrice: string | null = null,
) {
  const missingTerms =
    session.status === "complete" && session.consent?.terms_of_service !== "accepted";
  try {
    const result = await verifyCheckoutSession(connection, session, owner, withdrawal, knownPrice);
    const issue = missingTerms
      ? "missing_stripe_terms"
      : !result.verified
        ? "ownership"
        : owner.attempt
          ? null
          : "missing_confirmation";
    return { ...result, issue };
  } catch (error) {
    if (!missingTerms) throw error;
    return {
      priceId: owner.attempt?.price_id ?? null,
      verified: false,
      issue: "missing_stripe_terms",
    };
  }
}

async function verifyCheckoutSession(
  connection: SupporterConnection,
  stripeSession: Stripe.Checkout.Session,
  ownerInfo: SessionOwner,
  withdrawal: WithdrawalCheckout | undefined,
  knownPrice: string | null,
) {
  const { db, stripe } = connection;
  const { accountId, attempt, correlator, hasAttempt } = ownerInfo;
  const customerId = stripeObjectId(stripeSession.customer);
  const subscriptionId = stripeObjectId(stripeSession.subscription);
  const status = stripeSession.status;
  const owner = accountId
    ? await readPaymentOwner(db, accountId, connection.config.correlationSecret)
    : null;
  if (
    !owner?.valid ||
    correlator !== owner.correlator ||
    (attempt && (!hasAttempt || stripeSession.expires_at * 1000 !== attempt.expires_at_ms)) ||
    (attempt?.customer_id && attempt.customer_id !== customerId) ||
    (owner.customerId && owner.customerId !== customerId && (!withdrawal || !hasAttempt)) ||
    (status === "complete" ? !subscriptionId || !customerId : Boolean(subscriptionId)) ||
    (customerId && (await conflictingCheckoutCustomer(db, customerId, accountId)))
  )
    return { priceId: null, verified: false };
  const { priceId, priceMatches } = await checkoutLinePrice(
    connection,
    stripeSession,
    attempt,
    withdrawal ? { knownPrice, options: requestOptions(withdrawal) } : undefined,
  );
  if (
    !priceId ||
    !priceMatches ||
    (customerId && !(await stripeCustomer(connection, customerId, requestOptions(withdrawal))))
  )
    return { priceId, verified: false };
  const verified =
    subscriptionId && customerId
      ? await checkoutContractMatches(
          connection,
          stripeReadResponse(
            await stripe.subscriptions.retrieve(subscriptionId, {}, requestOptions(withdrawal)),
            stripeSubscription,
          ),
          subscriptionId,
          customerId,
          correlator,
          priceId,
          attempt,
          Boolean(withdrawal),
        )
      : status === "open" || status === "expired";
  return { priceId, verified };
}

async function checkoutContractMatches(
  connection: SupporterConnection,
  subscription: Stripe.Subscription,
  subscriptionId: string,
  customer: string,
  correlator: string,
  priceId: string,
  attempt: CheckoutAttempt | null,
  withdrawal: boolean,
) {
  if (
    subscription.id !== subscriptionId ||
    !isSupporterSubscription(subscription, connection, customer, correlator, priceId)
  )
    return false;
  if (!attempt) return true;
  const recorded = await recordedCheckoutAttempt(connection, attempt.id);
  return (
    recorded !== null &&
    (await matchesCheckoutSubscription(connection, subscription, recorded, withdrawal))
  );
}

async function conflictingCheckoutCustomer(
  db: D1Database,
  customerId: string,
  accountId: string | null,
) {
  return db
    .prepare("SELECT 1 FROM payment_accounts WHERE stripe_customer_id=? AND account_id IS NOT ?")
    .bind(customerId, accountId)
    .first();
}
