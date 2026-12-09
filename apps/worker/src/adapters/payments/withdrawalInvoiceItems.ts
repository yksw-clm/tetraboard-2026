import { invoiceId } from "./withdrawalInvoices";
import {
  PaymentReconciliationError,
  ReconciliationBudgetExceeded,
  stripeObjectId,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import { invoiceItemIdPattern, nextPageAfter, stripeModeResource, stripePage } from "./stripeReads";
import { readWithdrawalContract } from "./withdrawalContracts";
import { readWithdrawalDeletion } from "./withdrawalDeletionEvidence";
import {
  checkDestination,
  checkPriorDestinations,
  verifiedItemContract,
  type ItemContext,
} from "./withdrawalInvoiceItemDestination";
import {
  candidateContractIds,
  itemDisposition,
  observedInvoiceIds,
  readItemEvidence,
  rememberListedItems,
  type ItemEvidence,
} from "./withdrawalInvoiceItemEvidence";
import type { WithdrawalOutcome, WithdrawalStore, WithdrawalWork } from "./withdrawalStore";

function stripeInvoiceItem(item: Stripe.InvoiceItem) {
  const destination = stripeObjectId(item.invoice);
  return (
    stripeModeResource(item) &&
    item.object === "invoiceitem" &&
    invoiceItemIdPattern.test(item.id) &&
    Number.isSafeInteger(item.amount) &&
    stripeObjectId(item.customer) !== null &&
    (item.invoice === null || (destination !== null && invoiceId.test(destination)))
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
    stripePage(stripeInvoiceItem),
  );
  const contracts = new Set([contract.subscription.id]);
  const candidates = page.data
    .filter(
      (item) =>
        stripeObjectId(item.customer) === contract.customer &&
        item.livemode === livemode &&
        itemDisposition(item, contract.price, contracts) === "candidate",
    )
    .map((item) => ({ id: item.id, invoiceId: stripeObjectId(item.invoice) }));
  const next = nextPageAfter(page);
  if (next && next === work.cursor) throw new Error("Invalid invoice item pagination");
  return {
    cursor: next,
    discovered: rememberListedItems(store, contract.subscription.id, candidates),
  };
}

export async function reconcileWithdrawalInvoiceItem(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const evidence = readItemEvidence(work);
  const contracts = candidateContractIds(work, evidence);
  if (!work.parent_id || !invoiceItemIdPattern.test(work.target_id))
    return { issue: "invoice_item_ownership" };
  const owner = await readWithdrawalContract(store, work.parent_id, correlator, budget);
  if (!owner) return { issue: "invoice_item_ownership" };
  const context = {
    store,
    owner,
    contracts,
    correlator,
    budget,
    itemId: work.target_id,
    verifiedContracts: new Map([[owner.subscription.id, owner]]),
  };
  return inspectItem(context, evidence);
}

async function inspectItem(
  context: ItemContext,
  previous: ItemEvidence,
): Promise<WithdrawalOutcome> {
  const { store, owner } = context;
  const { livemode } = store.connection;
  let evidence = previous;
  try {
    const item = await retrieveItem(context);
    if (!item) {
      const deleted = await readDeletedItemEvidence(context, previous);
      if (!deleted) return { issue: "invoice_item_missing" };
      evidence = deleted;
      return await checkPriorDestinations(context, { evidence }, observedInvoiceIds(deleted), null);
    }
    if (item.livemode !== livemode || stripeObjectId(item.customer) !== owner.customer)
      return { issue: "invoice_item_ownership" };
    const id = stripeObjectId(item.invoice);
    const priorIds = observedInvoiceIds(previous);
    evidence = newItemObservation(previous, priorIds, id);
    evidence.itemContractId =
      item.parent?.type === "subscription_details"
        ? stripeObjectId(item.parent.subscription_details?.subscription)
        : null;
    const disposition = await latestItemDisposition(context, item);
    evidence.candidateContractIds = [...context.contracts];
    const current = id
      ? await checkDestination(context, id, evidence, {
          itemContract: disposition === "unknown" ? null : evidence.itemContractId,
        })
      : checkUnattachedItem(disposition, evidence);
    evidence = current.evidence;
    return await checkPriorDestinations(context, current, priorIds, id);
  } catch (error) {
    if (
      error instanceof PaymentReconciliationError ||
      error instanceof ReconciliationBudgetExceeded
    )
      return { issue: "invoice_item_unverified", evidence };
    throw error;
  }
}

function checkUnattachedItem(
  disposition: ReturnType<typeof itemDisposition>,
  evidence: ItemEvidence,
) {
  if (disposition === "outside") return { evidence: { ...evidence, status: "outside" as const } };
  return {
    issue: disposition === "unknown" ? "invoice_item_ownership" : "invoice_item_pending",
    evidence,
  };
}

function newItemObservation(
  previous: ItemEvidence,
  priorIds: Set<string>,
  id: string | null,
): ItemEvidence {
  return {
    ...previous,
    invoiceId: id,
    invoiceIds: [...new Set(id ? [...priorIds, id] : priorIds)],
    invoiceStatus: null,
    amountPaid: null,
    blockingInvoiceId: null,
    status: undefined,
    outsideContractId: null,
    itemContractId: null,
    invoiceContractId: null,
    lineContractIds: null,
  };
}

async function readDeletedItemEvidence(
  { store, owner, itemId }: ItemContext,
  previous: ItemEvidence,
) {
  const deletion = await readWithdrawalDeletion(store, itemId, owner.customer);
  if (!deletion) return null;
  const ids = observedInvoiceIds(previous);
  if (deletion.invoiceId) ids.add(deletion.invoiceId);
  return { ...previous, ...deletion, invoiceIds: [...ids], status: "deleted" as const };
}

function retrieveItem({ store, budget, itemId }: ItemContext) {
  const { stripe } = store.connection;
  return budgetedStripeRequest(
    budget,
    (options) => stripe.invoiceItems.retrieve(itemId, {}, options),
    (value) => stripeInvoiceItem(value) && value.id === itemId,
    true,
  ).catch((error: unknown) => {
    if (error instanceof PaymentReconciliationError && error.kind === "missing") return null;
    throw error;
  });
}

async function latestItemDisposition(context: ItemContext, item: Stripe.InvoiceItem) {
  const { owner, contracts, store } = context;
  const disposition = itemDisposition(item, owner.price, contracts);
  if (disposition !== "outside" || item.amount === 0) return disposition;
  const explicit = stripeObjectId(item.parent?.subscription_details?.subscription);
  const priceId = stripeObjectId(item.pricing?.price_details?.price);
  const other = await store
    .prepare(
      `SELECT target_id FROM payment_withdrawal_work
    WHERE ${store.scope()} AND kind='contract' AND target_id<>?7 AND (?8 IS NULL OR target_id=?8) AND ${store.gate}
    ORDER BY target_id`,
      owner.subscription.id,
      explicit,
    )
    .all<{ target_id: string }>();
  let unresolved = false;
  for (const id of new Set([...contracts, ...other.results.map(({ target_id }) => target_id)])) {
    if (id === owner.subscription.id || (explicit && explicit !== id)) continue;
    const candidate = await verifiedItemContract(context, id);
    if (!candidate) unresolved = true;
    if (candidate?.customer !== owner.customer || (!explicit && candidate.price !== priceId))
      continue;
    contracts.add(id);
    return "candidate";
  }
  return unresolved ? "unknown" : "outside";
}
