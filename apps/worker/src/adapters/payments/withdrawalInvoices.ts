import {
  PaymentReconciliationError,
  stripeObjectId,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import {
  currencyCode,
  nonnegativeInteger,
  invoiceLinePriceId,
  invoiceLineSubscriptionItem,
  invoiceSubscriptionId,
  nextPageAfter,
  stripeInvoice,
  stripeInvoiceLine,
  stripeModeResource,
  stripePage,
} from "./stripeReads";
import { readWithdrawalContract } from "./withdrawalContracts";
import type { WithdrawalOutcome, WithdrawalStore, WithdrawalWork } from "./withdrawalStore";

export const invoiceId = /^in_[A-Za-z0-9_]{1,252}$/;
export const invoicePaymentId = /^inpay_[A-Za-z0-9_]{1,249}$/;
export function stripeInvoicePayment(payment: Stripe.InvoicePayment) {
  return (
    stripeModeResource(payment) &&
    payment.object === "invoice_payment" &&
    stripeObjectId(payment.invoice) !== null &&
    currencyCode(payment.currency) &&
    (payment.amount_paid === null || nonnegativeInteger(payment.amount_paid)) &&
    Boolean(payment.payment && typeof payment.payment.type === "string") &&
    ["open", "paid", "canceled"].includes(payment.status) &&
    Boolean(
      payment.status_transitions &&
      (payment.status_transitions.paid_at === null ||
        nonnegativeInteger(payment.status_transitions.paid_at)),
    )
  );
}

export function matchesInvoicePayment(
  store: WithdrawalStore,
  invoice: Stripe.Invoice,
  payment: Stripe.InvoicePayment,
) {
  return (
    payment.livemode === store.connection.livemode &&
    payment.currency === invoice.currency &&
    stripeObjectId(payment.invoice) === invoice.id &&
    invoicePaymentId.test(payment.id)
  );
}

export async function readWithdrawalInvoice(
  store: WithdrawalStore,
  id: string,
  contractId: string,
  correlator: string,
  budget: ReconciliationBudget,
) {
  if (!invoiceId.test(id)) return null;
  const contract = await readWithdrawalContract(store, contractId, correlator, budget);
  if (!contract) return null;
  const invoice = await retrieveWithdrawalInvoice(store, id, budget);
  if (!invoice) return null;
  if (
    invoice.id !== id ||
    invoiceSubscriptionId(invoice) !== contractId ||
    stripeObjectId(invoice.customer) !== contract.customer
  )
    return null;
  return { invoice, contract };
}
export async function retrieveWithdrawalInvoice(
  store: WithdrawalStore,
  id: string,
  budget: ReconciliationBudget,
) {
  if (!invoiceId.test(id)) return null;
  const { stripe, livemode } = store.connection;
  return budgetedStripeRequest(
    budget,
    (options) => stripe.invoices.retrieve(id, {}, options),
    (value) =>
      stripeInvoice(value) &&
      value.id === id &&
      value.livemode === livemode &&
      currencyCode(value.currency) &&
      nonnegativeInteger(value.amount_paid),
    true,
  );
}

export async function hasOnlySupporterLines(
  store: WithdrawalStore,
  invoice: Stripe.Invoice,
  contract: { price: string; subscription: Stripe.Subscription },
  budget: ReconciliationBudget,
) {
  let page = invoice.lines;
  let matched = false;
  let previousAfter: string | null = null;
  for (;;) {
    for (const line of page.data) {
      if (line.amount === 0) continue;
      const item = invoiceLineSubscriptionItem(line);
      if (
        item?.subscriptionId !== contract.subscription.id ||
        item.proration ||
        invoiceLinePriceId(line) !== contract.price
      )
        return false;
      matched = true;
    }
    const after = nextPageAfter(page);
    if (!after) return matched;
    if (after === previousAfter) throw new Error("Invalid invoice line pagination");
    previousAfter = after;
    page = await budgetedStripeRequest(
      budget,
      (options) =>
        store.connection.stripe.invoices.listLineItems(
          invoice.id,
          { limit: 100, starting_after: after },
          options,
        ),
      stripePage(stripeInvoiceLine),
    );
  }
}

export async function scanWithdrawalInvoice(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  if (!work.parent_id) return { issue: "invoice_ownership" };
  const owned = await readWithdrawalInvoice(
    store,
    work.target_id,
    work.parent_id,
    correlator,
    budget,
  ).catch((error: unknown) => {
    if (error instanceof PaymentReconciliationError && error.kind === "missing")
      return "missing" as const;
    throw error;
  });
  if (owned === "missing") return { issue: "invoice_missing" };
  if (!owned) return { issue: "invoice_ownership" };
  const { invoice } = owned;
  const scan = work.cursor
    ? (JSON.parse(work.cursor) as { after: string; paid: number; total: number })
    : null;
  if (scan && scan.total !== invoice.amount_paid) return { issue: "invoice_changed" };
  const page = await budgetedStripeRequest(
    budget,
    (options) =>
      store.connection.stripe.invoicePayments.list(
        {
          invoice: invoice.id,
          limit: 100,
          starting_after: scan?.after,
        },
        options,
      ),
    stripePage(stripeInvoicePayment),
  );
  const after = nextPageAfter(page);
  if (after && after === scan?.after) throw new Error("Invalid invoice payment pagination");
  const result = invoicePaymentPage(store, invoice, page.data, scan?.paid ?? 0);
  if ("issue" in result) return result;
  const { paid, discovered } = result;
  if (after)
    return { cursor: JSON.stringify({ after, paid, total: invoice.amount_paid }), discovered };
  if (paid !== invoice.amount_paid) return { issue: "invoice_payment_total", discovered };
  if (invoiceEvidenceChanged(work, invoice))
    discovered.push(wakeInvoicePayments(store, invoice.id));
  const evidence = {
    amountPaid: invoice.amount_paid,
    paidAt: invoice.status_transitions.paid_at,
    status: invoice.status,
  };
  return { issue: invoiceCollectionIssue(invoice), discovered, evidence };
}

export function safePaymentTime(invoice: Stripe.Invoice, paidAt: number) {
  const { finalized_at, paid_at } = invoice.status_transitions;
  return (
    (finalized_at === null || finalized_at <= paidAt) &&
    (paid_at === null ? invoice.status !== "paid" : paidAt <= paid_at)
  );
}

function invoicePaymentPage(
  store: WithdrawalStore,
  invoice: Stripe.Invoice,
  payments: Stripe.InvoicePayment[],
  paid: number,
) {
  if (payments.some((payment) => !matchesInvoicePayment(store, invoice, payment)))
    return { issue: "invoice_payment_ownership" };
  for (const payment of payments) {
    if (payment.status !== "paid" || payment.amount_paid === 0) continue;
    if (
      payment.amount_paid === null ||
      payment.status_transitions.paid_at === null ||
      !safePaymentTime(invoice, payment.status_transitions.paid_at)
    )
      return { issue: "payment_time" };
    paid += payment.amount_paid;
  }
  const discovered = store.discoverMany(
    "payment",
    payments.map(({ id }) => id),
    invoice.id,
  );
  return { paid, discovered };
}

export type WithdrawalInvoiceProof = {
  amountPaid: number;
  paidAt: number | null;
  status: string | null;
};

function invoiceEvidenceChanged(work: WithdrawalWork, invoice: Stripe.Invoice) {
  if (!work.evidence) return false;
  const previous = JSON.parse(work.evidence) as WithdrawalInvoiceProof;
  return (
    previous.amountPaid !== invoice.amount_paid ||
    previous.paidAt !== invoice.status_transitions.paid_at ||
    previous.status !== invoice.status
  );
}

function invoiceCollectionIssue(invoice: Stripe.Invoice) {
  if (invoice.status === null) return "invoice_status";
  if (["draft", "open", "uncollectible"].includes(invoice.status)) return "invoice_collection";
}

function wakeInvoicePayments(store: WithdrawalStore, invoice: string) {
  return store.prepare(
    `UPDATE payment_withdrawal_work SET next_attempt_at_ms=0
    WHERE ${store.scope()} AND kind='payment' AND parent_id=?7 AND ${store.gate}`,
    invoice,
  );
}
