import { readWithdrawalIntent } from "./withdrawalCharge";
import { unpaidSourceIssue } from "./withdrawalInvoicePayments";
import {
  PaymentReconciliationError,
  stripeObjectId,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import {
  invoiceSubscriptionId,
  nextPageAfter,
  stripeInvoiceLine,
  stripeModeResource,
  stripePage,
} from "./stripeReads";
import { readWithdrawalContract } from "./withdrawalContracts";
import { invoiceItemId, readWithdrawalDeletion } from "./withdrawalDeletionEvidence";
import {
  matchesInvoicePayment,
  retrieveWithdrawalInvoice,
  stripeInvoicePayment,
} from "./withdrawalInvoices";
import type { WithdrawalOutcome, WithdrawalStore, WithdrawalWork } from "./withdrawalStore";

type ItemOwner = NonNullable<Awaited<ReturnType<typeof readWithdrawalContract>>>;

function ownedInvoiceItem(item: Stripe.InvoiceItem, owner: ItemOwner, livemode: boolean) {
  return (
    stripeModeResource(item) &&
    item.object === "invoiceitem" &&
    invoiceItemId.test(item.id) &&
    Number.isSafeInteger(item.amount) &&
    stripeObjectId(item.customer) === owner.customer &&
    item.livemode === livemode &&
    (item.invoice === null || stripeObjectId(item.invoice) !== null)
  );
}

export async function scanWithdrawalInvoiceItems(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const contract = await readWithdrawalContract(store, work.target_id, correlator, budget);
  if (!contract) return { issue: "invoice_item_ownership" };
  const { stripe, livemode } = store.connection;
  const page = await budgetedStripeRequest(
    budget,
    (options) =>
      stripe.invoiceItems.list(
        {
          customer: contract.customer,
          limit: 100,
          starting_after: work.cursor ?? undefined,
        },
        options,
      ),
    stripePage((item) => ownedInvoiceItem(item, contract, livemode)),
  );
  const ids = page.data
    .filter((item) => {
      const parent = stripeObjectId(item.parent?.subscription_details?.subscription);
      return (
        item.amount !== 0 &&
        (parent === contract.subscription.id ||
          (item.invoice === null &&
            item.parent === null &&
            stripeObjectId(item.pricing?.price_details?.price) === contract.price))
      );
    })
    .map(({ id }) => id);
  const next = nextPageAfter(page);
  if (next && next === work.cursor) throw new Error("Invalid invoice item pagination");
  return {
    cursor: next,
    discovered: store.discoverMany("invoice_item", ids, contract.subscription.id),
  };
}

export async function reconcileWithdrawalInvoiceItem(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const contract =
    work.parent_id && (await readWithdrawalContract(store, work.parent_id, correlator, budget));
  if (!contract || !invoiceItemId.test(work.target_id)) return { issue: "invoice_item_ownership" };
  const { stripe, livemode } = store.connection;
  const item = await budgetedStripeRequest(
    budget,
    (options) => stripe.invoiceItems.retrieve(work.target_id, {}, options),
    (value) => ownedInvoiceItem(value, contract, livemode) && value.id === work.target_id,
    true,
  ).catch((error: unknown) => {
    if (error instanceof PaymentReconciliationError && error.kind === "missing") return null;
    throw error;
  });
  if (!item) return confirmDeletedItem(store, work, contract, budget);
  if (item.invoice === null)
    return { issue: "invoice_item_pending", evidence: { invoiceId: null } };
  return checkItemInvoice(store, item, contract, budget);
}

async function confirmDeletedItem(
  store: WithdrawalStore,
  work: WithdrawalWork,
  contract: ItemOwner,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const deletion = await readWithdrawalDeletion(store, work.target_id, contract.customer);
  if (!deletion) return { issue: "invoice_item_missing" };
  const previous = work.evidence
    ? (JSON.parse(work.evidence) as { invoiceId?: string | null })
    : null;
  const id = deletion.invoiceId ?? previous?.invoiceId;
  if (id) {
    const destination = await retrieveItemInvoice(store, id, budget);
    if (!destination || stripeObjectId(destination.customer) !== contract.customer)
      return { issue: "invoice_item_destination" };
    const issue = await movedInvoicePaymentIssue(store, destination, budget, false);
    if (issue) return { issue };
  }
  return { evidence: { status: "deleted", ...deletion } };
}

async function checkItemInvoice(
  store: WithdrawalStore,
  item: Stripe.InvoiceItem,
  contract: ItemOwner,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const id = stripeObjectId(item.invoice)!;
  const invoice = await retrieveItemInvoice(store, id, budget);
  const evidence = {
    invoiceId: id,
    invoiceStatus: invoice?.status ?? null,
    amountPaid: invoice?.amount_paid ?? null,
  };
  if (
    !invoice ||
    stripeObjectId(invoice.customer) !== contract.customer ||
    !(await invoiceContainsItem(store, invoice, item.id, budget))
  )
    return { issue: "invoice_item_destination", evidence };
  if (invoiceSubscriptionId(invoice) === contract.subscription.id) {
    // The original contract's existing invoice flow verifies every associated payment.
    return {
      issue:
        invoice.status === "void" || invoice.status === "paid"
          ? undefined
          : "invoice_item_collection",
      evidence,
      discovered: [store.discover("invoice", invoice.id, contract.subscription.id)],
    };
  }
  const issue = await movedInvoicePaymentIssue(store, invoice, budget);
  return { evidence, issue };
}

function retrieveItemInvoice(store: WithdrawalStore, id: string, budget: ReconciliationBudget) {
  return retrieveWithdrawalInvoice(store, id, budget).catch((error: unknown) => {
    if (error instanceof PaymentReconciliationError && error.kind === "missing") return null;
    throw error;
  });
}

async function invoiceContainsItem(
  store: WithdrawalStore,
  invoice: Stripe.Invoice,
  id: string,
  budget: ReconciliationBudget,
) {
  let page = invoice.lines;
  let after: string | null = null;
  for (;;) {
    if (
      page.data.some(
        ({ parent }) =>
          parent?.type === "invoice_item_details" &&
          parent.invoice_item_details?.invoice_item === id,
      )
    )
      return true;
    const next = nextPageAfter(page);
    if (!next) return false;
    if (next === after) throw new Error("Invalid destination invoice line pagination");
    after = next;
    page = await budgetedStripeRequest(
      budget,
      (options) =>
        store.connection.stripe.invoices.listLineItems(
          invoice.id,
          { limit: 100, starting_after: next },
          options,
        ),
      stripePage(stripeInvoiceLine),
    );
  }
}

async function movedInvoicePaymentIssue(
  store: WithdrawalStore,
  invoice: Stripe.Invoice,
  budget: ReconciliationBudget,
  requireClosedInvoice = true,
) {
  let after: string | null = null;
  let paid = 0;
  let unsettled = false;
  const customer = stripeObjectId(invoice.customer)!;
  for (;;) {
    const page = await budgetedStripeRequest(
      budget,
      (options) =>
        store.connection.stripe.invoicePayments.list(
          {
            invoice: invoice.id,
            limit: 100,
            starting_after: after ?? undefined,
          },
          options,
        ),
      stripePage(stripeInvoicePayment),
    );
    for (const payment of page.data) {
      if (!matchesInvoicePayment(store, invoice, payment)) return "invoice_item_destination";
      if (payment.status === "paid" && payment.amount_paid !== 0) {
        if (payment.amount_paid === null) return "invoice_item_destination";
        paid += payment.amount_paid;
      } else {
        const intent = await readWithdrawalIntent(store, payment, customer, budget);
        if (intent === false) return "invoice_item_destination";
        const issue = unpaidSourceIssue(payment, intent, invoice);
        if (issue === "payment_unallocated") return "invoice_item_payment";
        if (issue) unsettled = true;
      }
    }
    const next = nextPageAfter(page);
    if (!next) break;
    if (next === after) throw new Error("Invalid destination invoice payment pagination");
    after = next;
  }
  if (paid !== 0 || invoice.amount_paid !== 0) return "invoice_item_payment";
  if (unsettled || (requireClosedInvoice && invoice.status !== "paid" && invoice.status !== "void"))
    return "invoice_item_collection";
}
