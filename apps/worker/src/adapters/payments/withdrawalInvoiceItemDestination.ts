import { readWithdrawalContract } from "./withdrawalContracts";
import type { ItemEvidence } from "./withdrawalInvoiceItemEvidence";
import type { WithdrawalOutcome } from "./withdrawalStore";
import {
  PaymentReconciliationError,
  ReconciliationBudgetExceeded,
  stripeObjectId,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import { readWithdrawalIntent } from "./withdrawalCharge";
import { unpaidSourceIssue } from "./withdrawalInvoicePayments";
import {
  matchesInvoicePayment,
  retrieveWithdrawalInvoice,
  stripeInvoicePayment,
} from "./withdrawalInvoices";
import { invoiceSubscriptionId, nextPageAfter, stripeInvoiceLine, stripePage } from "./stripeReads";
import type { WithdrawalStore } from "./withdrawalStore";

export function retrieveItemInvoice(
  store: WithdrawalStore,
  id: string,
  budget: ReconciliationBudget,
) {
  return retrieveWithdrawalInvoice(store, id, budget).catch((error: unknown) => {
    if (error instanceof PaymentReconciliationError && error.kind === "missing") return null;
    throw error;
  });
}

export async function invoiceContainsItem(
  store: WithdrawalStore,
  invoice: Stripe.Invoice,
  id: string,
  budget: ReconciliationBudget,
  subscription?: string,
) {
  let page = invoice.lines;
  let after: string | null = null;
  for (;;) {
    if (
      page.data.some(
        ({ parent }) =>
          parent?.type === "invoice_item_details" &&
          parent.invoice_item_details?.invoice_item === id &&
          (subscription === undefined || parent.invoice_item_details.subscription === subscription),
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

type MovedPaymentCheck = { issue?: string; paymentIds: string[] };

async function inspectMovedInvoicePayments(
  store: WithdrawalStore,
  invoice: Stripe.Invoice,
  budget: ReconciliationBudget,
  knownIds: string[],
  requireClosedInvoice: boolean,
  provenOutside: boolean,
): Promise<MovedPaymentCheck> {
  const ids = new Set(knownIds);
  const latest = new Map<string, Stripe.InvoicePayment>();
  let after: string | null = null;
  try {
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
        if (!matchesInvoicePayment(store, invoice, payment) || latest.has(payment.id))
          return { issue: "invoice_item_destination", paymentIds: [...ids] };
        latest.set(payment.id, payment);
        ids.add(payment.id);
      }
      const next = nextPageAfter(page);
      if (!next) break;
      if (next === after) throw new Error("Invalid destination invoice payment pagination");
      after = next;
    }
    const issue = await checkMovedPayments(store, invoice, latest, ids, budget, provenOutside);
    const open = requireClosedInvoice && invoice.status !== "paid" && invoice.status !== "void";
    return { issue: issue ?? (open ? "invoice_item_collection" : undefined), paymentIds: [...ids] };
  } catch (error) {
    if (
      error instanceof PaymentReconciliationError ||
      error instanceof ReconciliationBudgetExceeded
    )
      return { issue: "invoice_item_unverified", paymentIds: [...ids] };
    throw error;
  }
}

async function checkMovedPayments(
  store: WithdrawalStore,
  invoice: Stripe.Invoice,
  latest: Map<string, Stripe.InvoicePayment>,
  ids: Set<string>,
  budget: ReconciliationBudget,
  provenOutside: boolean,
) {
  let paid = 0;
  let issue: string | undefined;
  const customer = stripeObjectId(invoice.customer)!;
  for (const id of ids) {
    const payment =
      latest.get(id) ??
      (await budgetedStripeRequest(
        budget,
        (options) => store.connection.stripe.invoicePayments.retrieve(id, {}, options),
        stripeInvoicePayment,
      ));
    if (payment.id !== id || !matchesInvoicePayment(store, invoice, payment))
      return "invoice_item_destination";
    if (payment.status === "paid" && payment.amount_paid !== 0) {
      if (payment.amount_paid === null) return "invoice_item_destination";
      paid += payment.amount_paid;
    } else {
      const intent = await readWithdrawalIntent(store, payment, customer, budget);
      if (intent === false) return "invoice_item_destination";
      const source = unpaidSourceIssue(payment, intent, invoice);
      if (source === "payment_unallocated") issue = "invoice_item_payment";
      else if (source && !issue) issue = "invoice_item_collection";
    }
  }
  if (paid !== invoice.amount_paid || (!provenOutside && paid !== 0)) return "invoice_item_payment";
  return issue;
}

type ItemOwner = NonNullable<Awaited<ReturnType<typeof readWithdrawalContract>>>;
export type ItemContext = {
  store: WithdrawalStore;
  owner: ItemOwner;
  contracts: Set<string>;
  verifiedContracts: Map<string, ItemOwner>;
  correlator: string;
  budget: ReconciliationBudget;
  itemId: string;
};

export async function verifiedItemContract(context: ItemContext, id: string) {
  const existing = context.verifiedContracts.get(id);
  if (existing) return existing;
  const contract = await readWithdrawalContract(
    context.store,
    id,
    context.correlator,
    context.budget,
  );
  if (contract) context.verifiedContracts.set(id, contract);
  return contract;
}

type ItemCheck = Omit<WithdrawalOutcome, "evidence"> & { evidence: ItemEvidence };

export async function checkPriorDestinations(
  context: ItemContext,
  current: ItemCheck,
  priorIds: Set<string>,
  currentId: string | null,
): Promise<ItemCheck> {
  const discovered = [...(current.discovered ?? [])];
  let evidence = current.evidence;
  for (const id of priorIds) {
    if (id === currentId) continue;
    const excluded = current.evidence.status === "outside" && current.evidence.invoiceId === id;
    const prior = await checkDestination(context, id, evidence, excluded ? "outside" : "prior");
    evidence = prior.evidence;
    discovered.push(...(prior.discovered ?? []));
    if (prior.issue)
      return {
        issue: prior.issue,
        discovered,
        evidence: { ...evidence, blockingInvoiceId: id },
      };
  }
  return { ...current, evidence, discovered };
}

export async function checkDestination(
  context: ItemContext,
  id: string,
  previous: ItemEvidence,
  mode: "current" | "prior" | "outside",
): Promise<ItemCheck> {
  const { store, owner, budget, itemId, contracts } = context;
  const invoice = await retrieveItemInvoice(store, id, budget);
  const evidence =
    mode === "current" || (mode === "outside" && previous.invoiceId === id)
      ? {
          ...previous,
          invoiceStatus: invoice?.status ?? null,
          amountPaid: invoice?.amount_paid ?? null,
        }
      : previous;
  if (!invoice || stripeObjectId(invoice.customer) !== owner.customer)
    return { issue: "invoice_item_destination", evidence };
  const containsItem =
    (mode !== "outside" || Boolean(evidence.outsideContractId)) &&
    (await invoiceContainsItem(store, invoice, itemId, budget));
  if (mode === "current" && !containsItem) return { issue: "invoice_item_destination", evidence };
  const parent = invoiceSubscriptionId(invoice);
  if (mode !== "outside" && parent && contracts.has(parent)) {
    const matched = await verifiedItemContract(context, parent);
    if (matched?.customer !== owner.customer)
      return { issue: "invoice_item_destination", evidence };
    // The Stripe invoice's verified subscription owns the payment, even if the item has several candidates.
    return {
      issue:
        invoice.status === "void" || invoice.status === "paid"
          ? undefined
          : "invoice_item_collection",
      evidence,
      discovered: [store.discover("invoice", id, parent)],
    };
  }
  const outside =
    mode === "outside" &&
    parent &&
    parent === evidence.outsideContractId &&
    !contracts.has(parent) &&
    (await invoiceContainsItem(store, invoice, itemId, budget, parent));
  const payments = await inspectMovedInvoicePayments(
    store,
    invoice,
    budget,
    evidence.paymentIdsByInvoice?.[id] ?? [],
    containsItem && !outside,
    Boolean(outside),
  );
  return {
    issue: payments.issue,
    evidence: {
      ...evidence,
      paymentIdsByInvoice: { ...evidence.paymentIdsByInvoice, [id]: payments.paymentIds },
    },
  };
}
