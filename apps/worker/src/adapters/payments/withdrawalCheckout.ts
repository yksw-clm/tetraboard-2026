import { stripeObjectId, type ReconciliationBudget } from "@tetraboard/context-payments";
import { listCheckoutRecoveryPage } from "./checkoutAttemptRecovery";
import { checkoutSessionId, readCheckoutSession } from "./checkoutSessions";
import { budgetedStripeRequest } from "./stripe";
import { nextPageAfter, stripeCheckoutSession } from "./stripeReads";
import { stopOperation } from "./withdrawalDispatch";
import type { WithdrawalOutcome, WithdrawalStore, WithdrawalWork } from "./withdrawalStore";

export async function scanWithdrawalSessions(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const scan = work.cursor
    ? (JSON.parse(work.cursor) as { after: string; lower: number; upper: number })
    : null;
  const window = scan ?? (await checkoutSearchWindow(store));
  if (!window) return {};
  const { lower, upper } = window;
  const page = await listCheckoutRecoveryPage(
    store.connection,
    lower,
    upper,
    scan?.after ?? null,
    budget,
  );
  const matches = page.data.filter(
    (session) =>
      session.livemode === store.connection.livemode &&
      session.client_reference_id === correlator &&
      checkoutSessionId.test(session.id),
  );
  const after = nextPageAfter(page);
  return {
    cursor: after ? JSON.stringify({ after, lower, upper }) : null,
    discovered: store.discoverMany(
      "session",
      matches.map(({ id }) => id),
    ),
  };
}

async function checkoutSearchWindow(store: WithdrawalStore) {
  const earliest = await store
    .prepare(
      `SELECT MIN(a.accepted_at_ms) AS start FROM payment_checkout_attempts a
    WHERE a.account_id=?1 AND a.stripe_account_id=?3 AND a.livemode=?4 AND a.origin=?7
      AND a.first_sent_at_ms IS NOT NULL AND ${store.gate}
      AND (a.scan_until IS NOT NULL OR NOT EXISTS(SELECT 1 FROM payment_checkout_sessions s WHERE s.attempt_id=a.id
        AND s.stripe_account_id=?3 AND s.livemode=?4 AND s.account_id=?1 AND s.correlator=a.correlator
        AND s.price_id=a.price_id AND s.verified=1))`,
      store.connection.env.APP_ORIGIN,
    )
    .first<number>("start");
  return earliest === null
    ? null
    : {
        lower: Math.max(0, Math.floor(earliest / 1000) - 300),
        upper: Math.ceil(Date.now() / 1000),
      };
}

export async function stopWithdrawalSession(
  store: WithdrawalStore,
  id: string,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const { connection, lease } = store;
  const observation = { accountId: lease.accountId, budget };
  if (!checkoutSessionId.test(id)) return { issue: "checkout_ownership" };
  await store
    .prepare(
      `INSERT INTO payment_checkout_sessions (session_id,stripe_account_id,livemode)
    SELECT ?7,?3,?4 WHERE ${store.gate} ON CONFLICT DO NOTHING`,
      id,
    )
    .run();
  let session = await readCheckoutSession(connection, id, observation);
  if (session?.accountId !== lease.accountId || !session.verified)
    return { issue: "checkout_ownership" };
  if (session.stripeSession.status === "open") {
    const allowed = await stopOperation(store, "withdrawal_expire", id, () =>
      budgetedStripeRequest(
        budget,
        (options) =>
          connection.stripe.checkout.sessions.expire(
            id,
            {},
            {
              ...options,
              idempotencyKey: `withdrawal-expire:${id}`,
            },
          ),
        (response) =>
          stripeCheckoutSession(response) &&
          response.id === id &&
          response.livemode === connection.livemode &&
          response.status === "expired",
      ),
    );
    if (!allowed) return { issue: "checkout_open" };
    session = await readCheckoutSession(connection, id, observation);
  }

  if (session?.accountId !== lease.accountId || !session.verified)
    return { issue: "checkout_ownership" };
  if (session.stripeSession.status === "expired")
    return session.stripeSession.after_expiration?.recovery?.enabled
      ? { issue: "checkout_recovery_enabled" }
      : {};
  const subscription = stripeObjectId(session.stripeSession.subscription);
  const customer = stripeObjectId(session.stripeSession.customer);
  if (session.stripeSession.status !== "complete" || !subscription || !customer)
    return { issue: "checkout_unresolved" };
  return {
    discovered: [
      store.discover("contract", subscription, customer),
      store.discover("customer", customer),
    ],
  };
}

export async function unresolvedCheckoutAttempt(store: WithdrawalStore) {
  const { db, env, accountId, livemode } = store.connection;
  return Boolean(
    await db
      .prepare(`SELECT 1 FROM payment_checkout_attempts a
    WHERE a.account_id=?1 AND a.first_sent_at_ms IS NOT NULL
      AND (a.stripe_account_id<>?2 OR a.livemode<>?3 OR a.origin<>?4 OR NOT EXISTS(
        SELECT 1 FROM payment_checkout_sessions s JOIN payment_withdrawal_work w
          ON w.account_id=a.account_id AND w.requested_at_ms=?5 AND w.stripe_account_id=?2
            AND w.livemode=?3 AND w.kind='session' AND w.target_id=s.session_id AND w.pending=0
        WHERE s.attempt_id=a.id AND s.stripe_account_id=a.stripe_account_id AND s.livemode=a.livemode
          AND s.account_id=a.account_id AND s.correlator=a.correlator AND s.price_id=a.price_id
          AND s.verified=1 AND s.status IN ('expired','complete') AND s.requested_gen=s.reconciled_gen))
    LIMIT 1`)
      .bind(
        store.lease.accountId,
        accountId,
        Number(livemode),
        env.APP_ORIGIN,
        store.lease.requestedAtMs,
      )
      .first(),
  );
}
