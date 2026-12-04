import { stripeReadResponse, stripeResource } from "./stripeReads";
import { scanCancellationRenewals } from "./cancellationRenewalEvidence";
import { operationLeaseMs, operationRetryMs, finishDispatch } from "./checkoutStore";
import { requestSubscriptionFromOperation } from "./paymentOperationReceipts";
import { queueDeletedSupporter } from "./supporterHandoff";
import { readOwnedSubscription, type Cancellation } from "./supporterContracts";
import {
  customerSubscriptions,
  databaseNow,
  isEnded,
  paymentWritesOpen,
  stripeCustomer,
  stripeScope,
  type SupporterConnection,
} from "./supporterAccess";
import { createPaymentReconciler } from "./stripeAccountBinding";

async function sendCancellation(
  connection: SupporterConnection,
  request: Cancellation,
  lease: string,
) {
  const { db, env, stripe } = connection;
  const dispatch = crypto.randomUUID();
  const [allowed] = await db.batch<{ allowed_at_ms: number }>([
    db
      .prepare(`INSERT INTO payment_operation_dispatches (id,kind,operation_id,allowed_at_ms)
      SELECT ?1,'cancel',c.id,${databaseNow} FROM payment_cancellation_requests c
      WHERE c.id=?2 AND c.lease=?3 AND c.lease_until_ms>${databaseNow}
        AND c.status='pending' AND ${paymentWritesOpen(env)}
        AND (c.first_sent_at_ms IS NULL OR ((${databaseNow}-c.first_sent_at_ms) % 86400000)<82800000)
        AND NOT EXISTS(SELECT 1 FROM deleted_accounts WHERE id=c.account_id)
        AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1
          AND account_id=c.stripe_account_id AND livemode=c.livemode)
        AND EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=c.account_id
          AND correlator=c.correlator AND stripe_customer_id=c.customer_id) RETURNING allowed_at_ms`)
      .bind(dispatch, request.id, lease),
    db
      .prepare(`UPDATE payment_cancellation_requests SET first_sent_at_ms=COALESCE(first_sent_at_ms,${databaseNow})
      WHERE id=? AND changes()=1`)
      .bind(request.id),
  ]);
  if (allowed.meta.changes !== 1) return;
  const epoch =
    request.first_sent_at_ms === null
      ? 0
      : Math.floor((allowed.results[0].allowed_at_ms - request.first_sent_at_ms) / 86400000);
  let state = "unknown";
  try {
    const response = stripeReadResponse(
      await stripe.subscriptions.update(
        request.subscription_id,
        { cancel_at_period_end: true },
        { idempotencyKey: `cancel:${request.id}:${epoch}` },
      ),
      stripeResource,
    );
    if (response.id === request.subscription_id) state = "observed";
  } catch {
    // The response can be lost after Stripe applied the update.
  }
  await db.batch([
    finishDispatch(db, dispatch, state, request.subscription_id),
    ...queueDeletedSupporter(db, request.account_id, Date.now()),
  ]);
}

async function reflectCancellation(
  connection: SupporterConnection,
  request: Cancellation,
  lease: string,
) {
  const readOwned = async () => {
    const owned = await readOwnedSubscription(
      connection,
      request.account_id,
      request.subscription_id,
    );
    return owned?.customerId === request.customer_id &&
      owned.correlator === request.correlator &&
      owned.priceId === request.price_id
      ? owned.subscription
      : null;
  };
  const current = await readOwned();
  if (!current || current.cancel_at_period_end || isEnded(current)) return current;
  const customer = await stripeCustomer(connection, request.customer_id);
  const contracts =
    customer && (await customerSubscriptions(connection, request.customer_id, request.correlator));
  if (
    !contracts ||
    contracts.some(
      (subscription) => !isEnded(subscription) && subscription.id !== request.subscription_id,
    )
  )
    return null;
  await sendCancellation(connection, request, lease);
  return readOwned();
}

export async function reconcileCancellation(
  connection: SupporterConnection,
  request: Cancellation,
) {
  const { db, env } = connection;
  if (
    request.stripe_account_id !== connection.accountId ||
    request.livemode !== Number(connection.livemode) ||
    request.origin !== env.APP_ORIGIN ||
    (request.status !== "pending" && request.renewal_checked_at_ms !== null)
  )
    return;
  const lease = crypto.randomUUID();
  const acquired = await db
    .prepare(`UPDATE payment_cancellation_requests SET lease=?1,
    lease_until_ms=${databaseNow}+?2,next_attempt_at_ms=${databaseNow}+?3
    WHERE id=?4 AND (status='pending' OR (first_reflected_at_ms IS NOT NULL AND renewal_checked_at_ms IS NULL))
      AND lease_until_ms<=${databaseNow}`)
    .bind(lease, operationLeaseMs, operationRetryMs, request.id)
    .run();
  if (acquired.meta.changes !== 1) return;
  try {
    if (request.status !== "pending" && request.first_reflected_at_ms !== null) {
      await scanCancellationRenewals(connection, request, lease, request.first_reflected_at_ms);
      return;
    }
    const current = await reflectCancellation(connection, request, lease);
    if (!current || (!current.cancel_at_period_end && !isEnded(current))) return;
    const now = Date.now();
    const [observed] = await db.batch([
      db
        .prepare(`UPDATE payment_cancellation_requests SET first_reflected_at_ms=?1 WHERE id=?2
        AND lease=?3 AND lease_until_ms>=?1 AND first_reflected_at_ms IS NULL`)
        .bind(now, request.id, lease),
      requestSubscriptionFromOperation(db, request.subscription_id, now, true),
      ...queueDeletedSupporter(db, request.account_id, now),
    ]);
    if (observed.meta.changes === 1)
      await createPaymentReconciler(connection).reconcileSubscription(request.subscription_id);
    const reflectedAt = request.first_reflected_at_ms ?? now;
    await scanCancellationRenewals(connection, request, lease, reflectedAt);
    await db
      .prepare(`UPDATE payment_cancellation_requests SET status=?1,confirmed_at_ms=?2
      WHERE id=?3 AND lease=?4 AND lease_until_ms>=?2 AND first_reflected_at_ms IS NOT NULL`)
      .bind(isEnded(current) ? "ended" : "scheduled", Date.now(), request.id, lease)
      .run();
  } finally {
    await db
      .prepare(
        "UPDATE payment_cancellation_requests SET lease=NULL,lease_until_ms=0 WHERE id=? AND lease=?",
      )
      .bind(request.id, lease)
      .run();
  }
}

export async function maintainSupporterCancellations(connection: SupporterConnection) {
  const due = await connection.db
    .prepare(`SELECT * FROM payment_cancellation_requests
    WHERE (status='pending' OR (first_reflected_at_ms IS NOT NULL AND renewal_checked_at_ms IS NULL))
      AND next_attempt_at_ms<=? AND stripe_account_id=? AND livemode=?
    ORDER BY next_attempt_at_ms,id LIMIT 5`)
    .bind(Date.now(), ...stripeScope(connection))
    .all<Cancellation>();
  return Promise.allSettled(
    due.results.map((request) => reconcileCancellation(connection, request)),
  );
}
