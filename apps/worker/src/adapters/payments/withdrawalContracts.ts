import { pendingInvoiceItemIssue } from "./withdrawalInvoiceItems";
import {
  requireReconciliationBudget,
  stripeObjectId,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { matchesCheckoutSubscription, recordedCheckoutAttempt } from "./checkoutAttemptEvidence";
import { isSupporterSubscription, stripeCustomer } from "./supporterAccess";
import { budgetedStripeRequest } from "./stripe";
import { nextPageAfter, stripeInvoice, stripePage, stripeSubscription } from "./stripeReads";
import type { WithdrawalOutcome, WithdrawalStore, WithdrawalWork } from "./withdrawalStore";

const subscriptionId = /^sub_[A-Za-z0-9_]{1,251}$/;
const customerId = /^cus_[A-Za-z0-9_]{1,251}$/;

import { stopOperation } from "./withdrawalDispatch";

export async function scanWithdrawalCustomer(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const { connection } = store;
  const id = work.target_id;
  if (!customerId.test(id) || !(await knownCustomer(store, id)))
    return { issue: "customer_ownership" };
  const customer = await stripeCustomer(connection, id, {
    timeout: Math.min(10_000, requireReconciliationBudget(budget)),
  });
  if (!customer) return { issue: "customer_ownership" };
  const page = await budgetedStripeRequest(
    budget,
    (options) =>
      connection.stripe.subscriptions.list(
        {
          customer: id,
          status: "all",
          limit: 100,
          starting_after: work.cursor ?? undefined,
        },
        options,
      ),
    stripePage(stripeSubscription),
  );
  const after = nextPageAfter(page);
  if (after && after === work.cursor) throw new Error("Invalid subscription pagination");
  return {
    cursor: after,
    discovered: store.discoverMany(
      "contract",
      page.data
        .filter(
          (item) =>
            item.livemode === connection.livemode &&
            stripeObjectId(item.customer) === id &&
            item.metadata.tb_ref === correlator,
        )
        .map(({ id: sub }) => sub),
      id,
    ),
  };
}

async function knownCustomer(store: WithdrawalStore, id: string) {
  return Boolean(
    await store
      .prepare(
        `SELECT 1 WHERE ${store.gate}
    AND NOT EXISTS(SELECT 1 FROM payment_accounts WHERE stripe_customer_id=?7 AND account_id<>?1)
    AND (EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=?1 AND stripe_customer_id=?7)
      OR EXISTS(SELECT 1 FROM payment_checkout_sessions WHERE account_id=?1 AND stripe_account_id=?3
        AND livemode=?4 AND customer_id=?7 AND verified=1 AND status='complete')
      OR EXISTS(SELECT 1 FROM payment_subscriptions WHERE account_id=?1 AND stripe_customer_id=?7
        AND match_state IN ('matched','deleted_account')))`,
        id,
      )
      .first(),
  );
}

async function historicalPrice(store: WithdrawalStore, id: string, customer: string) {
  return store
    .prepare(
      `SELECT DISTINCT price FROM (
    SELECT reconciled_price_id AS price FROM payment_subscriptions
      WHERE subscription_id=?7 AND account_id=?1 AND stripe_customer_id=?8
    UNION SELECT price_id FROM payment_checkout_sessions WHERE subscription_id=?7 AND account_id=?1
      AND customer_id=?8 AND stripe_account_id=?3 AND livemode=?4 AND verified=1 AND status='complete'
    UNION SELECT price_id FROM payment_cancellation_requests WHERE subscription_id=?7 AND account_id=?1
      AND customer_id=?8 AND stripe_account_id=?3 AND livemode=?4 AND origin=?9
    UNION SELECT price_id FROM payment_withdrawal_invoices WHERE subscription_id=?7
      AND account_id=?1 AND withdrawal_requested_at_ms=?2 AND stripe_account_id=?3 AND livemode=?4
      AND customer_id=?8
    ) WHERE price IS NOT NULL AND ${store.gate} LIMIT 2`,
      id,
      customer,
      store.connection.env.APP_ORIGIN,
    )
    .all<{ price: string }>();
}

export async function readWithdrawalContract(
  store: WithdrawalStore,
  id: string,
  correlator: string,
  budget: ReconciliationBudget,
) {
  if (!subscriptionId.test(id)) return null;
  const { connection, lease } = store;
  const subscription = await budgetedStripeRequest(
    budget,
    (options) => connection.stripe.subscriptions.retrieve(id, {}, options),
    stripeSubscription,
  );
  const customer = stripeObjectId(subscription.customer);
  if (
    subscription.id !== id ||
    subscription.livemode !== connection.livemode ||
    subscription.metadata.tb_ref !== correlator ||
    !customer ||
    !customerId.test(customer)
  )
    return null;
  const known = await store
    .prepare(
      `SELECT 1 WHERE ${store.gate} AND
    NOT EXISTS(SELECT 1 FROM payment_accounts WHERE stripe_customer_id=?7 AND account_id<>?1)
    AND NOT EXISTS(SELECT 1 FROM payment_subscriptions WHERE subscription_id=?8 AND account_id IS NOT NULL
      AND (account_id<>?1 OR stripe_customer_id IS NOT ?7))
    AND NOT EXISTS(SELECT 1 FROM payment_cancellation_requests WHERE subscription_id=?8 AND account_id=?1
      AND (stripe_account_id<>?3 OR livemode<>?4 OR origin<>?9))`,
      customer,
      id,
      connection.env.APP_ORIGIN,
    )
    .first();
  if (!known) return null;
  const { tb_attempt, tb_offer_version } = subscription.metadata;
  const { results } = await historicalPrice(store, id, customer);
  if (results.length > 1) return null;
  const price = results[0]?.price ?? connection.config.priceId;
  if (tb_attempt || tb_offer_version) {
    const attempt = await recordedCheckoutAttempt(connection, tb_attempt);
    if (
      attempt?.account_id !== lease.accountId ||
      (results[0] && price !== attempt.price_id) ||
      !(await matchesCheckoutSubscription(connection, subscription, attempt, true))
    )
      return null;
    return { subscription, customer, price: attempt.price_id };
  }
  return (await knownCustomer(store, customer)) &&
    isSupporterSubscription(subscription, connection, customer, correlator, price)
    ? { subscription, customer, price }
    : null;
}

export function withdrawalContractEnded(subscription: Stripe.Subscription) {
  return (
    (subscription.status === "canceled" && subscription.ended_at !== null) ||
    subscription.status === "incomplete_expired"
  );
}

export async function stopAndScanWithdrawalContract(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const { connection } = store;
  const id = work.target_id;
  let contract = await readWithdrawalContract(store, id, correlator, budget);
  if (!contract) return { issue: "contract_ownership" };
  if (
    contract.subscription.status !== "canceled" &&
    !withdrawalContractEnded(contract.subscription)
  ) {
    await cancelWithdrawalContract(store, id, budget);
    contract = await readWithdrawalContract(store, id, correlator, budget);
  }
  if (!contract) return { issue: "contract_ownership" };

  const page = await budgetedStripeRequest(
    budget,
    (options) =>
      connection.stripe.invoices.list(
        {
          subscription: id,
          limit: 100,
          starting_after: work.cursor ?? undefined,
        },
        options,
      ),
    stripePage(stripeInvoice),
  );
  const after = nextPageAfter(page);
  if (after && after === work.cursor) throw new Error("Invalid invoice pagination");
  const issue = !withdrawalContractEnded(contract.subscription)
    ? "contract_active"
    : await pendingInvoiceItemIssue(store, contract, after, budget);
  return {
    cursor: after,
    issue,
    evidence: {
      endedAtMs:
        contract.subscription.ended_at === null ? null : contract.subscription.ended_at * 1000,
      endStatus: contract.subscription.status,
      checkedAtMs: Date.now(),
    },
    discovered: store.discoverMany(
      "invoice",
      page.data.map((invoice) => invoice.id),
      id,
    ),
  };
}

function cancelWithdrawalContract(
  store: WithdrawalStore,
  id: string,
  budget: ReconciliationBudget,
) {
  const { connection } = store;
  return stopOperation(store, "withdrawal_cancel", id, () =>
    budgetedStripeRequest(
      budget,
      (options) =>
        connection.stripe.subscriptions.cancel(id, { invoice_now: false, prorate: false }, options),
      (response) =>
        stripeSubscription(response) &&
        response.id === id &&
        response.livemode === connection.livemode &&
        withdrawalContractEnded(response),
    ),
  );
}
