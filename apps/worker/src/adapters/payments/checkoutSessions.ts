import {
  requestSubscriptionFromOperation,
  settleCheckoutReceipts,
} from "./paymentOperationReceipts";
import { stripeObjectId } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { checkoutAttempt, type CheckoutAttempt } from "./checkoutStore";
import { D1PaymentAccounts } from "./paymentAccounts";
import { createPaymentCorrelator } from "./correlator";
import { queueDeletedSupporter } from "./supporterHandoff";
import {
  isSupporterSubscription,
  readPaymentOwner,
  stripeCustomer,
  stripeScope,
  type SupporterConnection,
} from "./supporterAccess";
import { createPaymentReconciler } from "./stripeAccountBinding";

export const checkoutSessionId = /^cs_(?:test|live)_[a-zA-Z0-9_]{1,240}$/;
const attemptIdPattern = /^[0-9a-f-]{36}$/;
const correlatorPattern = /^v1_[a-zA-Z0-9_-]{43}$/;

type SessionRow = {
  requested_gen: number;
  reconciled_gen: number;
  checked_at_ms: number | null;
  account_id: string | null;
  status: string | null;
  customer_id: string | null;
  subscription_id: string | null;
  verified: number;
  owner_scan_after: string | null;
};

function readQueuedSession(connection: SupporterConnection, sessionId: string) {
  return connection.db
    .prepare(`SELECT requested_gen,reconciled_gen,checked_at_ms,account_id,status,
    customer_id,subscription_id,verified,owner_scan_after FROM payment_checkout_sessions
    WHERE session_id=? AND stripe_account_id=? AND livemode=?`)
    .bind(sessionId, ...stripeScope(connection))
    .first<SessionRow>();
}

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
    WHERE session_id=?2 AND requested_gen=?3 AND owner_scan_after IS ?4`)
    .bind(nextAfter, id, previous.requested_gen, previous.owner_scan_after)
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

export async function readCheckoutSession(connection: SupporterConnection, id: string) {
  const { db, stripe } = connection;
  const previous = await readQueuedSession(connection, id);
  if (!previous) return null;
  const stripeSession = await stripe.checkout.sessions.retrieve(id);
  if (stripeSession.id !== id || stripeSession.livemode !== connection.livemode) return null;

  const correlator = stripeSession.client_reference_id;
  const rawAttempt = stripeSession.metadata?.tb_attempt;
  const attemptId = rawAttempt && attemptIdPattern.test(rawAttempt) ? rawAttempt : null;
  const attempt = attemptId ? await checkoutAttempt(db, attemptId) : null;
  const status = stripeSession.status;
  const appSession = Boolean((correlator && correlatorPattern.test(correlator)) || attemptId);
  let accountId: string | null = null;
  let priceId: string | null = null;
  let verified = false;
  let issue: string | null = appSession ? "ownership" : "unrelated";
  const hasAttempt = attempt !== null && matchesAttempt(connection, attempt, stripeSession);
  const attemptOwner =
    hasAttempt &&
    correlator ===
      (await createPaymentCorrelator(connection.config.correlationSecret)(attempt.account_id));
  if (correlator && correlatorPattern.test(correlator) && (!attempt || attemptOwner)) {
    const owner = attemptOwner
      ? { accountId: attempt.account_id }
      : await findLegacyAccount(connection, id, correlator, previous);
    if (!owner) return null;
    accountId = owner.accountId;
  }

  if (appSession && correlator && stripeSession.mode === "subscription") {
    ({ priceId, verified } = await verifyCheckoutSession(connection, stripeSession, {
      accountId,
      attempt,
      correlator,
      hasAttempt,
    }));
    if (verified)
      issue = !attempt
        ? "missing_confirmation"
        : status === "complete" && stripeSession.consent?.terms_of_service !== "accepted"
          ? "missing_stripe_terms"
          : null;
  }
  return saveCheckoutObservation(connection, previous, stripeSession, {
    attemptId,
    attempt,
    accountId,
    priceId,
    verified,
    issue,
    appSession,
  });
}

type SessionOwner = {
  accountId: string | null;
  attempt: CheckoutAttempt | null;
  correlator: string;
  hasAttempt: boolean;
};

async function verifyCheckoutSession(
  connection: SupporterConnection,
  stripeSession: Stripe.Checkout.Session,
  ownerInfo: SessionOwner,
) {
  const { db, stripe } = connection;
  const { accountId, attempt, correlator, hasAttempt } = ownerInfo;
  const customerId = stripeObjectId(stripeSession.customer);
  const subscriptionId = stripeObjectId(stripeSession.subscription);
  const status = stripeSession.status;
  const { priceId, priceMatches } = await checkoutLinePrice(connection, stripeSession, attempt);
  const owner = accountId
    ? await readPaymentOwner(db, accountId, connection.config.correlationSecret)
    : null;
  const customerMatches =
    (!attempt?.customer_id || attempt.customer_id === customerId) &&
    (!owner?.customerId || owner.customerId === customerId) &&
    (!customerId ||
      (!(await db
        .prepare(
          "SELECT 1 FROM payment_accounts WHERE stripe_customer_id=? AND account_id IS NOT ?",
        )
        .bind(customerId, accountId)
        .first()) &&
        Boolean(await stripeCustomer(connection, customerId))));
  const subscriptionMatches =
    status === "complete"
      ? Boolean(
          subscriptionId &&
          customerId &&
          priceId &&
          priceMatches &&
          isSupporterSubscription(
            await stripe.subscriptions.retrieve(subscriptionId),
            connection,
            customerId,
            correlator,
            priceId,
          ),
        )
      : !subscriptionId;
  const verified = Boolean(
    accountId &&
    owner?.valid &&
    correlator === owner.correlator &&
    priceMatches &&
    customerMatches &&
    subscriptionMatches &&
    (status === "open" || status === "expired" || status === "complete") &&
    (!attempt || (hasAttempt && stripeSession.expires_at * 1000 === attempt.expires_at_ms)),
  );
  return { priceId, verified };
}

async function checkoutLinePrice(
  connection: SupporterConnection,
  stripeSession: Stripe.Checkout.Session,
  attempt: CheckoutAttempt | null,
) {
  const { stripe } = connection;
  const { status } = stripeSession;
  const items = await stripe.checkout.sessions.listLineItems(stripeSession.id, { limit: 2 });
  const [item] = items.data;
  const priceId = item?.price?.id ?? null;
  const priceMatches =
    !items.has_more &&
    items.data.length === 1 &&
    item?.quantity === 1 &&
    priceId === (attempt?.price_id ?? connection.config.priceId) &&
    (status !== "open" ||
      !attempt ||
      (stripeSession.currency === "jpy" &&
        stripeSession.amount_total === 480 &&
        stripeSession.payment_method_types.length === 1 &&
        stripeSession.payment_method_types[0] === "card"));
  return { priceId, priceMatches };
}

type SessionObservation = {
  attemptId: string | null;
  attempt: CheckoutAttempt | null;
  accountId: string | null;
  priceId: string | null;
  verified: boolean;
  issue: string | null;
  appSession: boolean;
};

async function saveCheckoutObservation(
  connection: SupporterConnection,
  previous: SessionRow,
  stripeSession: Stripe.Checkout.Session,
  observation: SessionObservation,
) {
  const { db } = connection;
  const { attemptId, attempt, accountId, priceId, verified, issue, appSession } = observation;
  const { id, status, client_reference_id: correlator } = stripeSession;
  const customerId = stripeObjectId(stripeSession.customer);
  const subscriptionId = stripeObjectId(stripeSession.subscription);
  const now = Date.now();
  const newFacts =
    previous.checked_at_ms === null ||
    previous.status !== status ||
    previous.customer_id !== customerId ||
    previous.subscription_id !== subscriptionId ||
    previous.account_id !== accountId ||
    previous.verified !== Number(verified);
  const statements = [
    db
      .prepare(`UPDATE payment_checkout_sessions SET attempt_id=COALESCE(?1,attempt_id),
      account_id=COALESCE(?2,account_id),correlator=COALESCE(?3,correlator),
      customer_id=COALESCE(?4,customer_id),subscription_id=COALESCE(?5,subscription_id),price_id=COALESCE(?6,price_id),
      status=?7,expires_at_ms=?8,terms_consent=?9,verified=?10,issue=?11,
      checked_at_ms=?12,reconciled_gen=?13,next_attempt_at_ms=?12,owner_scan_after=NULL
      WHERE session_id=?14 AND requested_gen=?13 AND checked_at_ms IS ?15
        AND (status IS NULL OR status='open' OR status=?7)`)
      .bind(
        attemptId,
        accountId,
        correlator && correlatorPattern.test(correlator) ? correlator : null,
        customerId,
        subscriptionId,
        priceId,
        status,
        stripeSession.expires_at * 1000,
        stripeSession.consent?.terms_of_service ?? null,
        Number(verified),
        issue,
        now,
        previous.requested_gen,
        id,
        previous.checked_at_ms,
      ),
  ];
  const needsSubscription =
    verified && (newFacts || previous.reconciled_gen < previous.requested_gen);
  if (needsSubscription && subscriptionId)
    statements.push(requestSubscriptionFromOperation(db, subscriptionId, now, true));
  if (accountId && newFacts) statements.push(...queueDeletedSupporter(db, accountId, now));
  statements.push(settleCheckoutReceipts(db, id, now));
  const [saved] = await db.batch(statements);

  if (needsSubscription && subscriptionId && saved.meta.changes === 1)
    await createPaymentReconciler(connection).reconcileSubscription(subscriptionId);
  return saved.meta.changes === 1 ? { stripeSession, verified, attempt, issue, appSession } : null;
}
