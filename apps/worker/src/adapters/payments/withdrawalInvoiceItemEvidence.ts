import { stripeObjectId } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import type { WithdrawalStore, WithdrawalWork } from "./withdrawalStore";

export type ItemEvidence = {
  candidateContractIds?: string[];
  listedInvoiceId?: string | null;
  listedGeneration?: number;
  invoiceIds?: string[];
  paymentIdsByInvoice?: Record<string, string[]>;
  outsideContractId?: string | null;
  itemContractId?: string | null;
  invoiceContractId?: string | null;
  lineContractIds?: (string | null)[] | null;
  invoiceId?: string | null;
  invoiceStatus?: string | null;
  amountPaid?: number | null;
  blockingInvoiceId?: string | null;
  status?: "outside" | "deleted";
  eventId?: string;
  observedAtMs?: number;
};

export function readItemEvidence(work: WithdrawalWork): ItemEvidence {
  return work.evidence ? (JSON.parse(work.evidence) as ItemEvidence) : {};
}

export function candidateContractIds(work: WithdrawalWork, evidence: ItemEvidence) {
  return new Set([
    ...(work.parent_id ? [work.parent_id] : []),
    ...(evidence.candidateContractIds ?? []),
  ]);
}

export function observedInvoiceIds(evidence: ItemEvidence) {
  return new Set([
    ...(evidence.invoiceIds ?? []),
    ...(evidence.invoiceId ? [evidence.invoiceId] : []),
    ...(evidence.listedInvoiceId ? [evidence.listedInvoiceId] : []),
  ]);
}

export function rememberListedItems(
  store: WithdrawalStore,
  contractId: string,
  items: { id: string; invoiceId: string | null }[],
) {
  if (!items.length) return [];
  const previousContracts =
    "COALESCE(json_extract(w.evidence,'$.candidateContractIds'),json_array(w.parent_id))";
  const newContract = `NOT EXISTS(SELECT 1 FROM json_each(${previousContracts}) WHERE value=excluded.parent_id)`;
  const newInvoice = "json_extract(excluded.evidence,'$.listedInvoiceId')";
  return [
    store.prepare(
      `INSERT INTO payment_withdrawal_work AS w
    (account_id,requested_at_ms,stripe_account_id,livemode,kind,target_id,parent_id,scheduled_gen,issue,evidence)
    SELECT ?1,?2,?3,?4,'invoice_item',json_extract(value,'$.id'),?7,?5,'invoice_item_unverified',
      json_object('listedInvoiceId',json_extract(value,'$.invoiceId'),'listedGeneration',?5,
        'candidateContractIds',json_array(?7),'invoiceIds',json_extract(value,'$.invoiceIds'))
    FROM json_each(?8) WHERE ${store.gate}
    ON CONFLICT DO UPDATE SET pending=1,next_attempt_at_ms=0,issue='invoice_item_unverified',
      evidence=json_set(COALESCE(w.evidence,'{}'),
        '$.candidateContractIds',json(CASE WHEN ${newContract}
          THEN json_insert(${previousContracts},'$[#]',excluded.parent_id) ELSE ${previousContracts} END),
        '$.listedInvoiceId',COALESCE(${newInvoice},json_extract(w.evidence,'$.listedInvoiceId')),
        '$.listedGeneration',?5,
        '$.invoiceIds',json((SELECT json_group_array(id) FROM (
          SELECT value AS id FROM json_each(w.evidence,'$.invoiceIds')
          UNION SELECT json_extract(w.evidence,'$.invoiceId')
          UNION SELECT json_extract(w.evidence,'$.listedInvoiceId')
          UNION SELECT ${newInvoice}
        ) WHERE id IS NOT NULL)))
    WHERE ${newContract}
       OR (${newInvoice} IS NOT NULL AND ${newInvoice} IS NOT json_extract(w.evidence,'$.listedInvoiceId'))`,
      contractId,
      JSON.stringify(
        items.map(({ id, invoiceId }) => ({
          id,
          invoiceId,
          invoiceIds: invoiceId ? [invoiceId] : [],
        })),
      ),
    ),
  ];
}

export function itemDisposition(item: Stripe.InvoiceItem, price: string, contracts: Set<string>) {
  if (item.amount === 0) return "outside";
  if (item.parent?.type === "subscription_details") {
    const parent = stripeObjectId(item.parent.subscription_details?.subscription);
    return parent ? (contracts.has(parent) ? "candidate" : "outside") : "unknown";
  }
  if (item.parent !== null) return "unknown";
  const priceId = stripeObjectId(item.pricing?.price_details?.price);
  return priceId ? (priceId === price ? "candidate" : "outside") : "unknown";
}
