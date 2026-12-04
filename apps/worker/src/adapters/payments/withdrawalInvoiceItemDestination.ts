import { readWithdrawalContract } from "./withdrawalContracts";
import type { ItemEvidence } from "./withdrawalInvoiceItemEvidence";
import type { WithdrawalOutcome, WithdrawalStore } from "./withdrawalStore";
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

async function invoiceItemLineContracts(
  store: WithdrawalStore,
  invoice: Stripe.Invoice,
  id: string,
  budget: ReconciliationBudget,
) {
  const contracts = new Set<string | null>();
  const seenLines = new Set<string>();
  let page = invoice.lines;
  for (;;) {
    for (const { id: lineId, parent } of page.data) {
      if (seenLines.has(lineId)) throw new PaymentReconciliationError("other");
      seenLines.add(lineId);
      if (
        parent?.type === "invoice_item_details" &&
        parent.invoice_item_details?.invoice_item === id
      )
        contracts.add(stripeObjectId(parent.invoice_item_details.subscription));
    }
    const next = nextPageAfter(page);
    if (!next) return [...contracts];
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
      if (next === after) throw new PaymentReconciliationError("other");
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
  let evidence =
    current.issue && currentId
      ? { ...current.evidence, blockingInvoiceId: currentId }
      : current.evidence;
  for (const id of priorIds) {
    if (id === currentId) continue;
    const prior = await checkDestination(context, id, evidence);
    evidence = prior.evidence;
    discovered.push(...(prior.discovered ?? []));
    if (prior.issue)
      return {
        issue: current.issue ?? prior.issue,
        discovered,
        evidence: { ...evidence, blockingInvoiceId: evidence.blockingInvoiceId ?? id },
      };
  }
  return { ...current, evidence, discovered };
}

export async function checkDestination(
  context: ItemContext,
  id: string,
  previous: ItemEvidence,
  current?: { itemContract: string | null },
): Promise<ItemCheck> {
  const { store, owner, budget, itemId } = context;
  let evidence = previous;
  try {
    const invoice = await retrieveWithdrawalInvoice(store, id, budget);
    if (!invoice || stripeObjectId(invoice.customer) !== owner.customer)
      return { issue: "invoice_item_destination", evidence };
    const parent = invoiceSubscriptionId(invoice) ?? null;
    if (current) {
      evidence = {
        ...evidence,
        invoiceStatus: invoice.status,
        amountPaid: invoice.amount_paid,
        invoiceContractId: parent,
      };
    }
    const lineContracts = await invoiceItemLineContracts(store, invoice, itemId, budget);
    if (current) evidence = { ...evidence, lineContractIds: lineContracts };
    const agrees =
      parent !== null &&
      parent === current?.itemContract &&
      lineContracts.length === 1 &&
      lineContracts[0] === parent;
    const known = parent !== null && context.contracts.has(parent);
    if (known && (!current || agrees))
      return await checkOwnedInvoice(context, invoice, parent, evidence);
    const provenOutside = agrees && !known;
    if (provenOutside) evidence = { ...evidence, status: "outside", outsideContractId: parent };
    return await checkDestinationPayments(
      context,
      invoice,
      evidence,
      Boolean(current) || lineContracts.length > 0,
      provenOutside,
    );
  } catch (error) {
    if (error instanceof PaymentReconciliationError && error.kind === "missing")
      return { issue: "invoice_item_destination", evidence };
    if (
      error instanceof PaymentReconciliationError ||
      error instanceof ReconciliationBudgetExceeded
    )
      return { issue: "invoice_item_unverified", evidence };
    throw error;
  }
}

async function checkOwnedInvoice(
  context: ItemContext,
  invoice: Stripe.Invoice,
  parent: string,
  evidence: ItemEvidence,
): Promise<ItemCheck> {
  const matched = await verifiedItemContract(context, parent);
  if (matched?.customer !== context.owner.customer)
    return { issue: "invoice_item_destination", evidence };
  return {
    issue:
      invoice.status === "void" || invoice.status === "paid"
        ? undefined
        : "invoice_item_collection",
    evidence,
    discovered: [
      context.store.discover("invoice", invoice.id, parent),
      ...context.store.discoverMany(
        "payment",
        evidence.paymentIdsByInvoice?.[invoice.id] ?? [],
        invoice.id,
      ),
    ],
  };
}

async function checkDestinationPayments(
  { store, budget }: ItemContext,
  invoice: Stripe.Invoice,
  evidence: ItemEvidence,
  present: boolean,
  provenOutside: boolean,
): Promise<ItemCheck> {
  const id = invoice.id;
  const payments = await inspectMovedInvoicePayments(
    store,
    invoice,
    budget,
    evidence.paymentIdsByInvoice?.[id] ?? [],
    present && !provenOutside,
    provenOutside,
  );
  return {
    issue: payments.issue,
    evidence: {
      ...evidence,
      paymentIdsByInvoice: { ...evidence.paymentIdsByInvoice, [id]: payments.paymentIds },
    },
  };
}
