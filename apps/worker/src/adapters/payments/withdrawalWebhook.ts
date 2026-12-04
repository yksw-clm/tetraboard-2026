import { stripeObjectId } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { chargeIdPattern } from "./withdrawalCharge";

export function refundEventCharge(event: Stripe.Event) {
  const object = event.data.object;
  const ref =
    event.type === "charge.refunded"
      ? object
      : event.type === "refund.created" ||
          event.type === "refund.updated" ||
          event.type === "refund.failed"
        ? event.data.object.charge
        : null;
  const charge = stripeObjectId(ref);
  return charge && chargeIdPattern.test(charge) ? charge : null;
}

type Scope = { db: D1Database; stripeAccountId: string; livemode: boolean };

const refundWithdrawalTarget = `EXISTS(SELECT 1 FROM payment_withdrawal_work w WHERE w.account_id=h.account_id
      AND w.requested_at_ms=h.requested_at_ms AND w.stripe_account_id=?1 AND w.livemode=?2
      AND w.kind='payment' AND w.charge_id=?3)
      OR EXISTS(SELECT 1 FROM payment_withdrawal_refunds r WHERE r.account_id=h.account_id
        AND r.requested_at_ms=h.requested_at_ms AND r.stripe_account_id=?1 AND r.livemode=?2 AND r.charge_id=?3)`;

export function queueWithdrawalRefund(scope: Scope, charge: string, now: number) {
  return scope.db
    .prepare(`UPDATE payment_deletion_handoff AS h
    SET requested_gen=requested_gen+1,next_attempt_at_ms=0,updated_at_ms=?4
    WHERE changes()=1 AND EXISTS(SELECT 1 FROM deleted_accounts d
      WHERE d.id=h.account_id AND d.requested_at_ms=h.requested_at_ms)
      AND (${refundWithdrawalTarget})`)
    .bind(scope.stripeAccountId, Number(scope.livemode), charge, now);
}

export async function refundWithdrawalAccounts(scope: Scope, charge: string) {
  const { results } = await scope.db
    .prepare(`SELECT h.account_id FROM payment_deletion_handoff h
    JOIN deleted_accounts d ON d.id=h.account_id AND d.requested_at_ms=h.requested_at_ms
    WHERE ${refundWithdrawalTarget} ORDER BY h.account_id LIMIT 5`)
    .bind(scope.stripeAccountId, Number(scope.livemode), charge)
    .all<{ account_id: string }>();
  return results.map(({ account_id }) => account_id);
}
