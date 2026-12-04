import type Stripe from "stripe";
import { stripeObjectId, type ReconciliationBudget } from "@tetraboard/context-payments";
import { databaseNow } from "./supporterAccess";
import { budgetedStripeRequest } from "./stripe";
import { currencyCode, nonnegativeInteger, stripeResource } from "./stripeReads";
import type { WithdrawalPaymentEvidence } from "./withdrawalInvoicePayments";
import type { WithdrawalStore, WithdrawalWork } from "./withdrawalStore";

export async function stopOperation<T>(
  store: WithdrawalStore,
  kind: "withdrawal_expire" | "withdrawal_cancel",
  id: string,
  request: () => Promise<T>,
) {
  const dispatch = crypto.randomUUID();
  const allowed = await store
    .prepare(
      `INSERT INTO payment_operation_dispatches
    (id,kind,operation_id,allowed_at_ms) SELECT ?7,?8,?9,${databaseNow} WHERE ${store.gate}`,
      dispatch,
      kind,
      id,
    )
    .run();
  if (allowed.meta.changes !== 1) return false;
  let observed = false;
  try {
    await request();
    observed = true;
  } catch {
    // Read the current target even when Stripe may have applied a change without returning it.
  }
  await store
    .prepare(
      `UPDATE payment_operation_dispatches SET result=?8,completed_at_ms=${databaseNow}
    WHERE id=?7 AND ${store.gate}`,
      dispatch,
      observed ? "observed" : "unknown",
    )
    .run();
  return true;
}

const dispatchMetadata = "tb_withdrawal";
export const refundKeySafeMs = 23 * 60 * 60_000;
const refundId = /^re_[A-Za-z0-9_]{1,251}$/;

type RefundDispatch = {
  id: string;
  account_id: string;
  requested_at_ms: number;
  payment_id: string;
  amount: number;
  currency: string;
  allowed_at_ms: number;
  refund_id: string | null;
  status: string;
};

export function inFlight(status: string | null) {
  return status === "unknown" || status === "pending" || status === "requires_action";
}

export function stripeRefund(refund: Stripe.Refund) {
  return (
    stripeResource(refund) &&
    refund.object === "refund" &&
    refundId.test(refund.id) &&
    ["pending", "requires_action", "succeeded", "failed", "canceled"].includes(
      refund.status ?? "",
    ) &&
    nonnegativeInteger(refund.amount) &&
    refund.amount > 0 &&
    currencyCode(refund.currency) &&
    nonnegativeInteger(refund.created) &&
    (refund.metadata === null ||
      (typeof refund.metadata === "object" &&
        Boolean(refund.metadata) &&
        Object.values(refund.metadata).every((value) => typeof value === "string")))
  );
}

async function readDispatches(store: WithdrawalStore, evidence: WithdrawalPaymentEvidence) {
  return store
    .prepare(
      `SELECT id,account_id,requested_at_ms,payment_id,amount,currency,allowed_at_ms,
    refund_id,status FROM payment_withdrawal_refunds WHERE stripe_account_id=?3 AND livemode=?4 AND charge_id=?7
      AND ${store.gate}`,
      evidence.chargeId,
    )
    .all<RefundDispatch>();
}

export async function reconcileDispatches(
  store: WithdrawalStore,
  work: WithdrawalWork,
  evidence: WithdrawalPaymentEvidence,
  refunds: Map<string, Stripe.Refund>,
) {
  const { results } = await readDispatches(store, evidence);
  let pending: RefundDispatch | undefined;
  const updates: D1PreparedStatement[] = [];
  for (const dispatch of results) {
    if (
      dispatch.account_id !== store.lease.accountId ||
      dispatch.requested_at_ms !== store.lease.requestedAtMs ||
      dispatch.currency !== evidence.currency ||
      dispatch.payment_id !== work.target_id
    )
      return { inconsistent: true };
    const matches = [...refunds.values()].filter(
      (refund) =>
        refund.id === dispatch.refund_id || refund.metadata?.[dispatchMetadata] === dispatch.id,
    );
    const observed = matches[0];
    if (
      matches.length > 1 ||
      (observed &&
        (observed.amount !== dispatch.amount ||
          (dispatch.refund_id !== null && observed.id !== dispatch.refund_id)))
    )
      return { inconsistent: true };
    if (!observed) {
      if (dispatch.status !== "unknown" || dispatch.refund_id !== null)
        return { inconsistent: true };
      pending = dispatch;
      continue;
    }
    if (dispatch.refund_id === observed.id && dispatch.status === observed.status) continue;
    updates.push(
      store.prepare(
        `UPDATE payment_withdrawal_refunds SET refund_id=?8,status=?9
      WHERE id=?7 AND ${store.scope()} AND ${store.gate}`,
        dispatch.id,
        observed.id,
        observed.status,
      ),
    );
  }
  return { pending, updates };
}

export async function authorizeRefund(
  store: WithdrawalStore,
  work: WithdrawalWork,
  evidence: WithdrawalPaymentEvidence,
  amount: number,
) {
  return store
    .prepare(
      `INSERT INTO payment_withdrawal_refunds
    (id,account_id,requested_at_ms,stripe_account_id,livemode,payment_id,charge_id,amount,currency,allowed_at_ms,status)
    SELECT ?7,?1,?2,?3,?4,?8,?9,?10,?11,${databaseNow},'unknown'
    WHERE ${store.gate}
    ON CONFLICT DO NOTHING RETURNING id,account_id,requested_at_ms,payment_id,amount,currency,allowed_at_ms,refund_id,status`,
      crypto.randomUUID(),
      work.target_id,
      evidence.chargeId,
      amount,
      evidence.currency,
    )
    .first<RefundDispatch>();
}

export async function sendRefund(
  store: WithdrawalStore,
  evidence: WithdrawalPaymentEvidence,
  dispatch: RefundDispatch,
  budget: ReconciliationBudget,
) {
  // A restored unknown dispatch remains tied to its original amount and idempotency key.
  const allowed = await store
    .prepare(
      `SELECT 1 FROM payment_withdrawal_refunds
    WHERE id=?7 AND ${store.scope()} AND status='unknown' AND refund_id IS NULL
      AND ${databaseNow}-allowed_at_ms BETWEEN 0 AND ?8 AND ${store.gate}`,
      dispatch.id,
      refundKeySafeMs,
    )
    .first();
  if (!allowed) return false;
  try {
    const result = await budgetedStripeRequest(
      budget,
      (options) =>
        store.connection.stripe.refunds.create(
          {
            charge: evidence.chargeId,
            amount: dispatch.amount,
            metadata: { [dispatchMetadata]: dispatch.id },
          },
          { ...options, idempotencyKey: `withdrawal-refund:${dispatch.id}` },
        ),
      (refund) =>
        stripeRefund(refund) &&
        stripeObjectId(refund.charge) === evidence.chargeId &&
        refund.amount === dispatch.amount &&
        refund.currency === evidence.currency &&
        refund.metadata?.[dispatchMetadata] === dispatch.id,
    );
    await store
      .prepare(
        `UPDATE payment_withdrawal_refunds SET refund_id=?8 WHERE id=?7
      AND refund_id IS NULL AND status='unknown' AND ${store.scope()} AND ${store.gate}`,
        dispatch.id,
        result.id,
      )
      .run();
  } catch {
    // A rejected or lost response leaves the dispatch unresolved until fresh Stripe reads.
  }
  return true;
}
