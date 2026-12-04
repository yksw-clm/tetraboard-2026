import { purchaseReviewPending } from "./purchaseReview";
import type Stripe from "stripe";
import { stripePaymentApiVersion } from "./stripe";
import {
  databaseNow,
  paymentWritesOpen,
  stripeScope,
  supporterSessionSql,
  type SupporterConnection,
  type SupporterIdentity,
} from "./supporterAccess";

export const checkoutConfirmationMs = 15 * 60_000;
export const checkoutExpiryMs = 65 * 60_000;
export const checkoutSendMarginMs = 32 * 60_000;
export const operationLeaseMs = 60_000;
export const operationRetryMs = 5 * 60_000;

export type CheckoutAttempt = {
  id: string;
  account_id: string;
  correlator: string;
  offer_version: string;
  origin: string;
  stripe_account_id: string;
  livemode: number;
  price_id: string;
  customer_id: string | null;
  params_json: string;
  accepted_at_ms: number;
  expires_at_ms: number;
  first_sent_at_ms: number | null;
  state: string;
  holds_slot: number;
  scan_after: string | null;
  scan_until: number | null;
  lease: string | null;
};

export const checkoutContractBlock = (
  id: string,
  correlator: string,
) => `${purchaseReviewPending(id)} OR EXISTS(
  SELECT 1 FROM payment_subscriptions s WHERE
    (s.account_id=${id} OR s.stripe_customer_id=(SELECT stripe_customer_id FROM payment_accounts WHERE account_id=${id})
      OR EXISTS(SELECT 1 FROM payment_checkout_sessions cs WHERE cs.subscription_id=s.subscription_id
        AND (cs.account_id=${id} OR cs.correlator=${correlator})))
    AND (s.requested_gen>s.reconciled_gen OR (s.match_state IS NOT 'missing'
      AND (s.status IS NULL OR (s.status NOT IN ('canceled','incomplete_expired') AND s.ended_at_ms IS NULL)))))
 OR EXISTS(SELECT 1 FROM payment_checkout_sessions cs WHERE
   (cs.account_id=${id} OR cs.correlator=${correlator})
   AND (cs.verified=0 OR cs.status='open' OR cs.requested_gen>cs.reconciled_gen)
   AND (cs.attempt_id IS NULL OR NOT EXISTS(SELECT 1 FROM payment_checkout_attempts a
       WHERE a.id=cs.attempt_id AND a.holds_slot=1)))`;

export function checkoutSlot(db: D1Database, accountId: string) {
  return db
    .prepare("SELECT * FROM payment_checkout_attempts WHERE account_id=? AND holds_slot=1")
    .bind(accountId)
    .first<CheckoutAttempt>();
}

export function checkoutAttempt(db: D1Database, id: string) {
  return db
    .prepare("SELECT * FROM payment_checkout_attempts WHERE id=?")
    .bind(id)
    .first<CheckoutAttempt>();
}

export function attemptSessionIds(db: D1Database, id: string) {
  return db
    .prepare(
      "SELECT session_id FROM payment_checkout_sessions WHERE attempt_id=? ORDER BY session_id LIMIT 2",
    )
    .bind(id)
    .all<{ session_id: string }>();
}

export async function reserveCheckout(
  connection: SupporterConnection,
  identity: SupporterIdentity,
  data: {
    id: string;
    correlator: string;
    offerVersion: string;
    transferVersion: string | null;
    hash: string;
    customerId: string | null;
    expiresAtMs: number;
    params: Stripe.Checkout.SessionCreateParams;
  },
) {
  const { db, env, config } = connection;
  await db.batch([
    db
      .prepare(`INSERT INTO payment_accounts (account_id,correlator,created_at_ms)
      SELECT ?1,?3,${databaseNow} WHERE ${supporterSessionSql("?1", "?2")}
        AND ${paymentWritesOpen(env)}
        AND EXISTS(SELECT 1 FROM payment_checkout_confirmations
          WHERE token_hash=?4 AND account_id=?1 AND session_id=?2 AND offer_version=?5
            AND expires_at_ms>${databaseNow} AND attempt_id IS NULL)
      ON CONFLICT DO NOTHING`)
      .bind(identity.accountId, identity.sessionId, data.correlator, data.hash, data.offerVersion),
    db
      .prepare(`INSERT INTO payment_checkout_attempts
      (id,account_id,correlator,confirmation_hash,offer_version,transfer_version,accepted_at_ms,
        origin,stripe_account_id,livemode,price_id,customer_id,expires_at_ms,send_before_ms,params_json)
      SELECT ?1,?2,?3,?4,?5,?6,${databaseNow},?7,?8,?9,?10,?11,?12,?13,?14
      WHERE ${supporterSessionSql("?2", "?15")} AND ${paymentWritesOpen(env)}
        AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?8 AND livemode=?9)
        AND EXISTS(SELECT 1 FROM payment_checkout_confirmations WHERE token_hash=?4 AND account_id=?2
          AND session_id=?15 AND offer_version=?5 AND expires_at_ms>${databaseNow} AND attempt_id IS NULL)
        AND EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=?2 AND correlator=?3 AND stripe_customer_id IS ?11)
        AND NOT (${checkoutContractBlock("?2", "?3")})
      ON CONFLICT DO NOTHING`)
      .bind(
        data.id,
        identity.accountId,
        data.correlator,
        data.hash,
        data.offerVersion,
        data.transferVersion,
        env.APP_ORIGIN,
        ...stripeScope(connection),
        config.priceId,
        data.customerId,
        data.expiresAtMs,
        data.expiresAtMs - checkoutSendMarginMs,
        JSON.stringify({ apiVersion: stripePaymentApiVersion, params: data.params }),
        identity.sessionId,
      ),
    attachConfirmations(connection, identity.accountId, data.offerVersion),
  ]);
}

function attachConfirmations(connection: SupporterConnection, accountId: string, version: string) {
  // Every confirmation displayed before this reservation stays tied to this attempt.
  return connection.db
    .prepare(`UPDATE payment_checkout_confirmations SET attempt_id=(
    SELECT id FROM payment_checkout_attempts WHERE account_id=?1 AND holds_slot=1 AND offer_version=?2)
    WHERE account_id=?1 AND offer_version=?2 AND attempt_id IS NULL AND expires_at_ms>${databaseNow}`)
    .bind(accountId, version);
}

export async function claimCheckoutDispatch(
  connection: SupporterConnection,
  attempt: CheckoutAttempt,
  identity: SupporterIdentity,
) {
  const { db, env } = connection;
  const dispatch = crypto.randomUUID();
  const [result] = await db.batch([
    db
      .prepare(`INSERT INTO payment_operation_dispatches (id,kind,operation_id,allowed_at_ms)
      SELECT ?1,'checkout',a.id,${databaseNow} FROM payment_checkout_attempts a WHERE a.id=?2
        AND a.account_id=?3 AND a.holds_slot=1 AND a.state IN ('reserved','unknown')
        AND a.send_before_ms>${databaseNow} AND a.lease_until_ms<=${databaseNow}
        AND ${supporterSessionSql("a.account_id", "?4")} AND ${paymentWritesOpen(env)}
        AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1
          AND account_id=a.stripe_account_id AND livemode=a.livemode)
        AND EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=a.account_id
          AND correlator=a.correlator AND stripe_customer_id IS a.customer_id)
        AND NOT (${checkoutContractBlock("a.account_id", "a.correlator")})
        AND NOT EXISTS(SELECT 1 FROM payment_checkout_sessions WHERE attempt_id=a.id)`)
      .bind(dispatch, attempt.id, identity.accountId, identity.sessionId),
    db
      .prepare(`UPDATE payment_checkout_attempts SET state='unknown',
      first_sent_at_ms=COALESCE(first_sent_at_ms,${databaseNow}),
      lease=?1,lease_until_ms=${databaseNow}+?2,next_attempt_at_ms=${databaseNow}+?3
      WHERE id=?4 AND changes()=1`)
      .bind(dispatch, operationLeaseMs, operationRetryMs, attempt.id),
  ]);
  return result.meta.changes === 1 ? dispatch : null;
}

export function finishDispatch(
  db: D1Database,
  id: string,
  result: string,
  externalId: string | null,
) {
  return db
    .prepare(`UPDATE payment_operation_dispatches SET completed_at_ms=${databaseNow},
    result=?, external_id=? WHERE id=?`)
    .bind(result, externalId, id);
}

export async function reconcileCheckoutSlot(
  connection: SupporterConnection,
  attempt: CheckoutAttempt,
) {
  const { db } = connection;
  await db
    .prepare(`UPDATE payment_checkout_attempts AS a SET
    state=CASE WHEN (SELECT COUNT(*) FROM payment_checkout_sessions s WHERE s.attempt_id=a.id)>1 THEN 'review'
      WHEN EXISTS(SELECT 1 FROM payment_checkout_sessions s WHERE s.attempt_id=a.id AND s.verified=0) THEN 'review'
      ELSE COALESCE((SELECT s.status FROM payment_checkout_sessions s WHERE s.attempt_id=a.id),a.state) END,
    holds_slot=CASE WHEN lease_until_ms<=?1
      AND NOT (${purchaseReviewPending("a.account_id")})
      AND EXISTS(SELECT 1 FROM payment_checkout_sessions WHERE attempt_id=a.id)
      AND NOT EXISTS(SELECT 1 FROM payment_checkout_sessions s WHERE s.attempt_id=a.id AND NOT (
        s.verified=1 AND s.issue IS NULL AND s.requested_gen=s.reconciled_gen
        AND (s.status IS 'expired' OR (s.status IS 'complete' AND EXISTS(
          SELECT 1 FROM payment_subscriptions p WHERE p.subscription_id=s.subscription_id
            AND p.account_id=a.account_id AND p.match_state='matched' AND p.status IS NOT NULL
            AND p.requested_gen=p.reconciled_gen)))))
      THEN 0 ELSE holds_slot END,next_attempt_at_ms=?2
    WHERE a.id=?3 AND a.holds_slot=1`)
    .bind(Date.now(), Date.now() + operationRetryMs, attempt.id)
    .run();
}
