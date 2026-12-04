import { stripeObjectId } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { nonnegativeInteger } from "./stripeReads";
import type { WithdrawalStore } from "./withdrawalStore";

export const invoiceItemId = /^ii_[A-Za-z0-9_]{1,252}$/;
type Scope = { db: D1Database; stripeAccountId: string; livemode: boolean };

export function recordWithdrawalDeletion(scope: Scope, event: Stripe.Event, now: number) {
  if (event.type !== "invoiceitem.deleted" || !nonnegativeInteger(event.created)) return [];
  const item = event.data.object;
  if (
    !item ||
    item.object !== "invoiceitem" ||
    item.livemode !== event.livemode ||
    !invoiceItemId.test(item.id)
  )
    return [];
  const customer = stripeObjectId(item.customer);
  const invoice = stripeObjectId(item.invoice);
  if (!customer || (item.invoice !== null && !invoice)) return [];
  const { db } = scope;
  const values = [scope.stripeAccountId, Number(scope.livemode), item.id] as const;
  return [
    db
      .prepare(`INSERT INTO payment_withdrawal_item_deletions
      (stripe_account_id,livemode,invoice_item_id,customer_id,invoice_id,event_id,observed_at_ms)
      SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE changes()=1 AND (
        EXISTS(SELECT 1 FROM payment_withdrawal_work w WHERE w.stripe_account_id=?1 AND w.livemode=?2
          AND w.kind='invoice_item' AND w.target_id=?3)
        OR EXISTS(SELECT 1 FROM payment_deletion_handoff h JOIN deleted_accounts d
          ON d.id=h.account_id AND d.requested_at_ms=h.requested_at_ms
          WHERE EXISTS(SELECT 1 FROM payment_accounts a WHERE a.account_id=d.id AND a.stripe_customer_id=?4)
            OR EXISTS(SELECT 1 FROM payment_checkout_sessions s WHERE s.account_id=d.id AND s.customer_id=?4
              AND s.stripe_account_id=?1 AND s.livemode=?2 AND s.verified=1))
      ) ON CONFLICT DO NOTHING`)
      .bind(...values, customer, invoice, event.id, event.created * 1000),
    db
      .prepare(`UPDATE payment_deletion_handoff AS h SET
      requested_gen=requested_gen+1,next_attempt_at_ms=0,updated_at_ms=?4
      WHERE changes()=1 AND EXISTS(SELECT 1 FROM payment_withdrawal_work w JOIN deleted_accounts d
        ON d.id=w.account_id AND d.requested_at_ms=w.requested_at_ms
        WHERE w.account_id=h.account_id AND w.requested_at_ms=h.requested_at_ms AND w.stripe_account_id=?1
          AND w.livemode=?2 AND w.kind='invoice_item' AND w.target_id=?3)`)
      .bind(...values, now),
  ];
}

export function readWithdrawalDeletion(store: WithdrawalStore, id: string, customer: string) {
  return store
    .prepare(
      `SELECT event_id AS eventId,observed_at_ms AS observedAtMs,invoice_id AS invoiceId
    FROM payment_withdrawal_item_deletions WHERE stripe_account_id=?3 AND livemode=?4
      AND invoice_item_id=?7 AND customer_id=?8 AND observed_at_ms>=?2-(?2%1000) AND ${store.gate}
    ORDER BY observed_at_ms DESC,event_id LIMIT 1`,
      id,
      customer,
    )
    .first<{ eventId: string; observedAtMs: number; invoiceId: string | null }>();
}
