import { rereadWithdrawalCharge } from "./withdrawalCharge";
import {
  requireReconciliationBudget,
  stripeObjectId,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import { nextPageAfter, stripePage } from "./stripeReads";
import {
  readWithdrawalPayment,
  type OwnedWithdrawalPayment,
  type WithdrawalPaymentEvidence,
} from "./withdrawalInvoicePayments";
import type { WithdrawalOutcome, WithdrawalStore, WithdrawalWork } from "./withdrawalStore";

import {
  authorizeRefund,
  inFlight,
  reconcileDispatches,
  refundKeySafeMs,
  sendRefund,
  stripeRefund,
} from "./withdrawalDispatch";

function matchesCharge(refund: Stripe.Refund, charge: Stripe.Charge) {
  const customer = stripeObjectId(refund.customer);
  return (
    stripeObjectId(refund.charge) === charge.id &&
    refund.currency === charge.currency &&
    stripeObjectId(refund.payment_intent) === stripeObjectId(charge.payment_intent) &&
    (refund.customer === undefined ||
      refund.customer === null ||
      (customer !== null && customer === stripeObjectId(charge.customer))) &&
    refund.created >= charge.created
  );
}

async function readRefunds(
  store: WithdrawalStore,
  charge: Stripe.Charge,
  budget: ReconciliationBudget,
) {
  const refunds = new Map<string, Stripe.Refund>();
  let after: string | null = null;
  for (;;) {
    const page = await budgetedStripeRequest(
      budget,
      (options) =>
        store.connection.stripe.refunds.list(
          {
            charge: charge.id,
            limit: 100,
            starting_after: after ?? undefined,
          },
          options,
        ),
      stripePage(stripeRefund),
    );
    for (const refund of page.data) {
      if (!matchesCharge(refund, charge) || refunds.has(refund.id)) return null;
      refunds.set(refund.id, refund);
    }
    const next = nextPageAfter(page);
    if (next && next === after) throw new Error("Invalid refund pagination");
    if (!next) return refunds;
    after = next;
  }
}

function sameEvidence(previous: WithdrawalPaymentEvidence, current: WithdrawalPaymentEvidence) {
  return (
    previous.chargeId === current.chargeId &&
    previous.invoiceId === current.invoiceId &&
    previous.amount === current.amount &&
    previous.currency === current.currency
  );
}

async function paymentTiming(
  store: WithdrawalStore,
  work: WithdrawalWork,
  evidence: WithdrawalPaymentEvidence,
) {
  const receiptSecond = Math.floor(store.lease.requestedAtMs / 1000) * 1000;
  const { captureNotBeforeMs, captureBeforeMs, paidAtMs } = evidence;
  // Compare disjoint seconds using the proven capture bounds, never the allocation alone.
  const issue =
    captureNotBeforeMs > paidAtMs
      ? "payment_time_conflict"
      : paidAtMs === receiptSecond
        ? "same_second"
        : "payment_time_unknown";
  if (issue !== "payment_time_conflict") {
    if (captureBeforeMs !== null && captureBeforeMs <= receiptSecond)
      return { decision: "before" } as const;
    if (captureNotBeforeMs > receiptSecond) return { decision: "after" } as const;
  }
  const review = await store
    .prepare(
      `SELECT decision FROM payment_withdrawal_reviews
    WHERE ${store.scope()} AND payment_id=?7 AND charge_id=?8 AND paid_at_ms=?9 AND amount=?10
      AND currency=?11 AND capture_not_before_ms=?12 AND ${store.gate} ORDER BY generation DESC LIMIT 1`,
      work.target_id,
      evidence.chargeId,
      paidAtMs,
      evidence.amount,
      evidence.currency,
      captureNotBeforeMs,
    )
    .first<{ decision: "before" | "after" | "unknown" }>();
  return { decision: review?.decision ?? "unknown", issue };
}

async function confirmRefunds(
  store: WithdrawalStore,
  work: WithdrawalWork,
  owned: OwnedWithdrawalPayment,
  budget: ReconciliationBudget,
) {
  const refunds = await readRefunds(store, owned.charge, budget);
  const charge = refunds && (await rereadWithdrawalCharge(store, owned.charge, budget));
  if (!refunds || !charge) return { issue: "refund_ownership" };
  let succeeded = 0;
  let unsettled = false;
  for (const refund of refunds.values()) {
    if (refund.status === "succeeded") succeeded += refund.amount;
    if (inFlight(refund.status)) unsettled = true;
  }
  const evidence = { ...owned.evidence, succeededAmount: succeeded };
  const observation = await reconcileDispatches(store, work, evidence, refunds);
  if (observation.inconsistent || succeeded > evidence.amount)
    return { issue: "refund_ownership", evidence };
  const discovered = observation.updates;
  if (unsettled || charge.amount_refunded !== succeeded)
    return { issue: unsettled ? "refund_pending" : "refund_total", evidence, discovered };
  return { evidence, dispatch: observation.pending, discovered };
}

export async function reconcileWithdrawalPayment(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
): Promise<WithdrawalOutcome> {
  const { owned, issue } = await readWithdrawalPayment(store, work, correlator, budget);
  if (!owned) return { issue };
  const previous = work.evidence ? (JSON.parse(work.evidence) as WithdrawalPaymentEvidence) : null;
  if (previous && !sameEvidence(previous, owned.evidence)) return { issue: "payment_changed" };
  if (!(await linkRefundCharge(store, work, owned.evidence.chargeId)))
    return { issue: "charge_ownership" };
  const timing = await paymentTiming(store, work, owned.evidence);
  if (timing.decision === "before") return { evidence: owned.evidence };
  if (timing.decision === "unknown") return { issue: timing.issue, evidence: owned.evidence };

  const current = await confirmRefunds(store, work, owned, budget);
  if (current.issue || !current.evidence) return current;
  const { evidence, dispatch, discovered } = current;
  const remaining = evidence.amount - evidence.succeededAmount;
  if (remaining === 0 && !dispatch) return { evidence, discovered };
  // Reopen a completed receipt before authorizing a replacement refund.
  if (work.pending === 0) return { issue: "refund_due", evidence, discovered };
  if (
    dispatch &&
    (dispatch.amount !== remaining || Date.now() - dispatch.allowed_at_ms >= refundKeySafeMs)
  )
    return { issue: "refund_unknown", evidence, discovered };
  if (remaining <= 0) return { issue: "refund_unknown", evidence, discovered };
  requireReconciliationBudget(budget);
  if (discovered?.length) await store.connection.db.batch(discovered);
  const operation = dispatch ?? (await authorizeRefund(store, work, evidence, remaining));
  if (!operation || !(await sendRefund(store, evidence, operation, budget)))
    return { issue: "refund_unknown", evidence, discovered };
  const refreshed = await confirmRefunds(store, work, owned, budget);
  if (refreshed.issue || !refreshed.evidence) return refreshed;
  return {
    issue:
      !refreshed.dispatch && refreshed.evidence.succeededAmount === evidence.amount
        ? undefined
        : "refund_pending",
    evidence: refreshed.evidence,
    discovered: refreshed.discovered,
  };
}

async function linkRefundCharge(store: WithdrawalStore, work: WithdrawalWork, charge: string) {
  return Boolean(
    await store
      .prepare(
        `UPDATE payment_withdrawal_work SET charge_id=?8
    WHERE ${store.scope()} AND kind='payment' AND target_id=?7 AND (charge_id IS NULL OR charge_id=?8)
      AND ${store.gate} RETURNING target_id`,
        work.target_id,
        charge,
      )
      .first(),
  );
}
