import { hasPurchaseReview } from "./purchaseReview";
import { reconcileCheckoutSlot } from "./checkoutStore";
import { checkoutParams, priceIsValid } from "./checkoutParameters";
import { queueCheckoutSession } from "./paymentOperationReceipts";
import type { SupporterCheckoutInput } from "@tetraboard/protocol";
import type Stripe from "stripe";
import { stripePaymentApiVersion } from "./stripe";
import { digest } from "../../crypto";
import {
  attemptSessionIds,
  checkoutAttempt,
  checkoutContractBlock,
  checkoutExpiryMs,
  claimCheckoutDispatch,
  finishDispatch,
  reserveCheckout,
  type CheckoutAttempt,
} from "./checkoutStore";
import { checkoutSessionId, readCheckoutSession } from "./checkoutSessions";
import { stripeCheckoutAssociation, stripePage, stripeReadResponse } from "./stripeReads";
import {
  connectSupporter,
  customerSubscriptions,
  databaseNow,
  paymentWritesOpen,
  supporterSessionSql,
  hostedStripeUrl,
  isEnded,
  readPaymentOwner,
  stripeCustomer,
  supporterWritesAvailable,
  validSupporterSession,
  type SupporterConnection,
  type SupporterEnvironment,
  type SupporterIdentity,
} from "./supporterAccess";
import { queueDeletedSupporter } from "./supporterHandoff";
import { configuredCheckoutOffer, type CheckoutOfferVersion } from "./supporterOfferVersions";

type CheckoutResult =
  | { code: "closed" | "unavailable" | "review" | "processing" | "confirmation_required" }
  | { code: "ready"; url: string };
const processing = { code: "processing" } as const;

async function readConfirmation(
  connection: SupporterConnection,
  identity: SupporterIdentity,
  hash: string,
  version: string,
) {
  return connection.db
    .prepare(`SELECT attempt_id FROM payment_checkout_confirmations
    WHERE token_hash=? AND account_id=? AND session_id=? AND offer_version=? AND expires_at_ms>${databaseNow}`)
    .bind(hash, identity.accountId, identity.sessionId, version)
    .first<{ attempt_id: string | null }>();
}

export function sameAttemptEnvironment(connection: SupporterConnection, attempt: CheckoutAttempt) {
  return (
    attempt.stripe_account_id === connection.accountId &&
    attempt.livemode === Number(connection.livemode) &&
    attempt.origin === connection.env.APP_ORIGIN
  );
}

async function checkCustomerForCheckout(
  connection: SupporterConnection,
  customerId: string,
  attempt: CheckoutAttempt,
) {
  const customer = await stripeCustomer(connection, customerId);
  if (!customer || customer.balance !== 0 || (customer.discount ?? null) !== null) return false;
  const subscriptions = await customerSubscriptions(connection, customerId, attempt.correlator);
  if (!subscriptions || subscriptions.some((subscription) => !isEnded(subscription))) return false;
  const sessions = stripeReadResponse(
    await connection.stripe.checkout.sessions.list({
      customer: customerId,
      status: "open",
      limit: 2,
    }),
    stripePage(stripeCheckoutAssociation),
  );
  return (
    !sessions.has_more &&
    sessions.data.length <= 1 &&
    sessions.data.every(
      (session) =>
        session.client_reference_id === attempt.correlator &&
        session.metadata?.tb_attempt === attempt.id,
    )
  );
}

async function sendCheckout(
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
    session = await stripe.checkout.sessions.create(request.params, {
      idempotencyKey: `checkout:${attempt.id}`,
    });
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

export async function startSupporterCheckout(
  env: SupporterEnvironment,
  identity: SupporterIdentity,
  input: SupporterCheckoutInput,
): Promise<CheckoutResult> {
  const offer = configuredCheckoutOffer(env, identity.accountId);
  if (!offer) return { code: "closed" };
  if (
    input.offerVersion !== offer.version ||
    input.transferConsent?.version !==
      (offer.transfer.decision === "required" ? offer.transfer.version : undefined)
  )
    return { code: "confirmation_required" };
  if (!(await validSupporterSession(env, identity)) || !(await supporterWritesAvailable(env)))
    return { code: "unavailable" };
  const connection = await connectSupporter(env);
  if (!connection) return { code: "unavailable" };
  const hash = await digest(input.confirmationToken);
  const confirmation = await readConfirmation(connection, identity, hash, offer.version);
  if (!confirmation) return { code: "confirmation_required" };
  if (await hasPurchaseReview(connection.db, identity.accountId)) return { code: "review" };
  const { db } = connection;
  const owner = await readPaymentOwner(db, identity.accountId, connection.config.correlationSecret);
  if (!owner.valid) return { code: "review" };
  const attempt = await reserveConfirmedAttempt(
    connection,
    identity,
    hash,
    confirmation.attempt_id,
    owner,
    offer,
  );
  if (!attempt || attempt.holds_slot !== 1) return { code: "confirmation_required" };
  if (
    !sameAttemptEnvironment(connection, attempt) ||
    attempt.account_id !== identity.accountId ||
    attempt.correlator !== owner.correlator ||
    attempt.offer_version !== offer.version ||
    attempt.price_id !== connection.config.priceId ||
    attempt.state === "review"
  )
    return { code: "review" };

  try {
    return await checkoutUrl(connection, attempt, identity, hash);
  } catch {
    return processing;
  }
}

async function reserveConfirmedAttempt(
  connection: SupporterConnection,
  identity: SupporterIdentity,
  hash: string,
  existingId: string | null,
  owner: Awaited<ReturnType<typeof readPaymentOwner>>,
  offer: CheckoutOfferVersion,
) {
  const { db, env } = connection;
  if (!existingId) {
    const expiresAtMs = Math.floor((Date.now() + checkoutExpiryMs) / 1000) * 1000;
    const id = crypto.randomUUID();
    await reserveCheckout(connection, identity, {
      id,
      hash,
      correlator: owner.correlator,
      offerVersion: offer.version,
      transferVersion: offer.transfer.decision === "required" ? offer.transfer.version : null,
      customerId: owner.customerId,
      expiresAtMs,
      params: checkoutParams(
        env.APP_ORIGIN,
        connection.config.priceId,
        owner.correlator,
        id,
        owner.customerId,
        expiresAtMs,
        offer.checkoutText,
        offer.version,
      ),
    });
  }
  const selectedId = (await readConfirmation(connection, identity, hash, offer.version))
    ?.attempt_id;
  return selectedId ? await checkoutAttempt(db, selectedId) : null;
}

async function checkoutUrl(
  connection: SupporterConnection,
  attempt: CheckoutAttempt,
  identity: SupporterIdentity,
  hash: string,
): Promise<CheckoutResult> {
  const { db } = connection;
  if (!(await priceIsValid(connection))) return { code: "unavailable" };
  const ids = (await attemptSessionIds(db, attempt.id)).results;
  if (ids.length > 1) return { code: "review" };
  let sessionId: string | null = ids[0]?.session_id ?? null;
  if (!sessionId) {
    // When rejoining, the Customer is determined exclusively from the previously verified binding.
    if (
      attempt.customer_id &&
      !(await checkCustomerForCheckout(connection, attempt.customer_id, attempt))
    )
      return processing;
    sessionId = await sendCheckout(connection, attempt, identity);
  }
  if (!sessionId) return processing;
  const observation = await readCheckoutSession(connection, sessionId);
  if (!observation) return processing;
  await reconcileCheckoutSlot(connection, attempt);
  const session = observation.stripeSession;
  if (!observation.verified || observation.attempt?.id !== attempt.id) return { code: "review" };
  const url = hostedStripeUrl(session.url, "checkout.stripe.com");
  if (!url || session.status !== "open" || session.expires_at * 1000 <= Date.now())
    return processing;

  const customer = typeof session.customer === "string" ? session.customer : session.customer?.id;
  if (customer && !(await checkCustomerForCheckout(connection, customer, attempt)))
    return processing;
  return (await canReturnCheckoutUrl(connection, identity, attempt, session.id, hash))
    ? { code: "ready", url }
    : processing;
}

async function canReturnCheckoutUrl(
  connection: SupporterConnection,
  identity: SupporterIdentity,
  attempt: CheckoutAttempt,
  sessionId: string,
  hash: string,
) {
  const { db, env, config } = connection;
  const offer = configuredCheckoutOffer(env, identity.accountId);
  if (!offer || offer.version !== attempt.offer_version) return false;
  return Boolean(
    await db
      .prepare(`SELECT 1 FROM payment_checkout_attempts a WHERE a.id=?1 AND a.account_id=?2
    AND a.holds_slot=1 AND a.state='open' AND a.offer_version=?5 AND a.price_id=?6
    AND ${supporterSessionSql("a.account_id", "?3")} AND ${paymentWritesOpen(env)}
    AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=a.stripe_account_id AND livemode=a.livemode)
    AND EXISTS(SELECT 1 FROM payment_checkout_confirmations WHERE token_hash=?4 AND session_id=?3 AND account_id=?2
      AND attempt_id=a.id AND expires_at_ms>${databaseNow})
    AND (SELECT COUNT(*) FROM payment_checkout_sessions WHERE attempt_id=a.id)=1
    AND EXISTS(SELECT 1 FROM payment_checkout_sessions WHERE attempt_id=a.id AND session_id=?7
      AND status='open' AND verified=1 AND issue IS NULL AND requested_gen=reconciled_gen AND expires_at_ms>${databaseNow})
    AND NOT (${checkoutContractBlock("a.account_id", "a.correlator")})`)
      .bind(
        attempt.id,
        identity.accountId,
        identity.sessionId,
        hash,
        offer.version,
        config.priceId,
        sessionId,
      )
      .first(),
  );
}
