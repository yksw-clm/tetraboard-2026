import { chargeIdPattern, readWithdrawalCharge, readWithdrawalIntent } from "./withdrawalCharge";
import { stripeObjectId, type ReconciliationBudget } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import { nextPageAfter, stripePage } from "./stripeReads";
import {
  hasOnlySupporterLines,
  invoicePaymentId,
  matchesInvoicePayment,
  readWithdrawalInvoice,
  safePaymentTime,
  stripeInvoicePayment,
  type WithdrawalInvoiceProof,
} from "./withdrawalInvoices";
import type { WithdrawalStore, WithdrawalWork } from "./withdrawalStore";

async function singleIntentAllocation(
  store: WithdrawalStore,
  id: string,
  payment: Stripe.InvoicePayment,
  budget: ReconciliationBudget,
) {
  let after: string | null = null;
  let matched = false;
  for (;;) {
    const page = await budgetedStripeRequest(
      budget,
      (options) =>
        store.connection.stripe.invoicePayments.list(
          {
            payment: { type: "payment_intent", payment_intent: id },
            limit: 100,
            starting_after: after ?? undefined,
          },
          options,
        ),
      stripePage(stripeInvoicePayment),
    );
    for (const row of page.data) {
      if (row.status === "canceled") continue;
      if (
        matched ||
        row.id !== payment.id ||
        stripeObjectId(row.invoice) !== stripeObjectId(payment.invoice) ||
        row.status !== "paid" ||
        row.amount_paid !== payment.amount_paid ||
        row.currency !== payment.currency ||
        row.livemode !== payment.livemode ||
        row.payment.type !== "payment_intent" ||
        stripeObjectId(row.payment.payment_intent) !== id
      )
        return false;
      matched = true;
    }
    const next = nextPageAfter(page);
    if (after !== null && next === after) throw new Error("Invalid payment allocation pagination");
    if (!next) return matched;
    after = next;
  }
}

export type WithdrawalPaymentEvidence = {
  chargeId: string;
  invoiceId: string;
  paidAtMs: number;
  captureNotBeforeMs: number;
  captureBeforeMs: number | null;
  amount: number;
  currency: string;
  succeededAmount: number;
  checkedAtMs: number;
};

export type OwnedWithdrawalPayment = {
  evidence: WithdrawalPaymentEvidence;
  charge: Stripe.Charge;
};

export async function readWithdrawalPayment(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
): Promise<{ issue?: string; owned?: OwnedWithdrawalPayment }> {
  if (!work.parent_id || !invoicePaymentId.test(work.target_id))
    return { issue: "payment_ownership" };
  const invoiceRow = await store
    .prepare(
      `SELECT parent_id,evidence,issue,cursor FROM payment_withdrawal_work WHERE
    ${store.scope()} AND kind='invoice' AND target_id=?7 AND ${store.gate}`,
      work.parent_id,
    )
    .first<{
      parent_id: string;
      evidence: string | null;
      issue: string | null;
      cursor: string | null;
    }>();
  const source =
    invoiceRow?.parent_id &&
    (await readWithdrawalInvoice(store, work.parent_id, invoiceRow.parent_id, correlator, budget));
  if (!source) return { issue: "invoice_ownership" };
  const { invoice, contract } = source;
  const { stripe } = store.connection;
  const payment = await budgetedStripeRequest(
    budget,
    (options) => stripe.invoicePayments.retrieve(work.target_id, {}, options),
    stripeInvoicePayment,
  );
  if (payment.id !== work.target_id || !matchesInvoicePayment(store, invoice, payment))
    return { issue: "payment_ownership" };
  const intent = await readWithdrawalIntent(store, payment, contract.customer, budget);
  if (intent === false) return { issue: "payment_ownership" };
  if (payment.status !== "paid" || payment.amount_paid === 0)
    return work.evidence
      ? { issue: "payment_changed" }
      : { issue: unpaidSourceIssue(payment, intent, invoice) };
  if (!invoicePaymentProofMatches(invoiceRow, invoice))
    return { issue: "invoice_payment_unverified" };
  return readCapturedPayment(store, payment, intent, source, budget);
}

async function readCapturedPayment(
  store: WithdrawalStore,
  payment: Stripe.InvoicePayment,
  intent: Stripe.PaymentIntent | null,
  source: NonNullable<Awaited<ReturnType<typeof readWithdrawalInvoice>>>,
  budget: ReconciliationBudget,
): Promise<{ issue?: string; owned?: OwnedWithdrawalPayment }> {
  const { invoice, contract } = source;
  const { paid_at: paidAt } = payment.status_transitions;
  const amount = payment.amount_paid;
  if (
    paidAt === null ||
    amount === null ||
    amount > invoice.amount_paid ||
    !safePaymentTime(invoice, paidAt)
  )
    return { issue: "payment_time" };
  const chargeRef =
    payment.payment.type === "charge"
      ? stripeObjectId(payment.payment.charge)
      : intent && stripeObjectId(intent.latest_charge);
  if (!chargeRef || !chargeIdPattern.test(chargeRef)) return { issue: "payment_source" };
  if (
    intent &&
    (intent.status !== "succeeded" ||
      intent.amount_received !== amount ||
      !(await singleIntentAllocation(store, intent.id, payment, budget)))
  )
    return { issue: "payment_allocation" };
  const charge = await readWithdrawalCharge(
    store,
    chargeRef,
    payment,
    {
      amount,
      customer: contract.customer,
      intentId: intent?.id ?? null,
    },
    budget,
  );
  if (!charge) return { issue: "charge_ownership" };
  const evidence = paymentEvidence(invoice.id, charge, paidAt, amount, intent !== null);
  const provenBefore =
    evidence.captureBeforeMs !== null &&
    charge.created <= paidAt &&
    evidence.captureBeforeMs <= Math.floor(store.lease.requestedAtMs / 1000) * 1000;
  if (!provenBefore && !(await hasOnlySupporterLines(store, invoice, contract, budget)))
    return { issue: "invoice_allocation" };
  return { owned: { charge, evidence } };
}

function invoicePaymentProofMatches(
  row: { evidence: string | null; issue: string | null; cursor: string | null } | null,
  invoice: Stripe.Invoice,
) {
  if (!row?.evidence || row.cursor || (row.issue && row.issue !== "invoice_collection"))
    return false;
  const proof = JSON.parse(row.evidence) as WithdrawalInvoiceProof;
  return (
    proof.amountPaid === invoice.amount_paid &&
    proof.paidAt === invoice.status_transitions.paid_at &&
    proof.status === invoice.status
  );
}

function paymentEvidence(
  invoiceId: string,
  charge: Stripe.Charge,
  paidAt: number,
  amount: number,
  followsIntentSuccess: boolean,
): WithdrawalPaymentEvidence {
  return {
    chargeId: charge.id,
    invoiceId,
    paidAtMs: paidAt * 1000,
    captureNotBeforeMs: charge.created * 1000,
    // Stripe credits attached PaymentIntents after they succeed. The allocation second
    // is an upper bound in that flow, including an already succeeded Intent attached later.
    captureBeforeMs: followsIntentSuccess ? (paidAt + 1) * 1000 : null,
    amount,
    currency: charge.currency,
    succeededAmount: 0,
    checkedAtMs: Date.now(),
  };
}

export function unpaidSourceIssue(
  payment: Stripe.InvoicePayment,
  intent: Stripe.PaymentIntent | null,
  invoice: Stripe.Invoice,
) {
  if (!intent) return "payment_source";
  if (intent.amount_received > 0) return "payment_unallocated";
  if (payment.status === "paid" && payment.amount_paid === 0 && intent.status === "succeeded")
    return;
  if (
    intent.status === "canceled" &&
    (payment.status === "canceled" || invoice.status === "void" || invoice.status === "paid")
  )
    return;
  return "payment_pending";
}
