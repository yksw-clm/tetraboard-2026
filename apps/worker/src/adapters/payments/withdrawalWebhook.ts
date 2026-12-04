import type Stripe from "stripe";

export async function recordWithdrawalRefundWebhook(
  db: D1Database,
  event: Stripe.Event,
  stripeAccountId: string,
  charge: string,
) {
  const now = Date.now();
  const scope = [stripeAccountId, Number(event.livemode), charge] as const;
  const [receipt] = await db.batch([
    db
      .prepare(`INSERT OR IGNORE INTO payment_webhook_events
      (event_id,event_type,received_at_ms,processed_at_ms) VALUES (?,?,?,?)`)
      .bind(event.id, event.type, now, now),
    db
      .prepare(`UPDATE payment_withdrawal_work SET next_attempt_at_ms=0
      WHERE stripe_account_id=?1 AND livemode=?2 AND kind='payment'
        AND json_extract(evidence,'$.chargeId')=?3 AND changes()=1`)
      .bind(...scope),
    db
      .prepare(`UPDATE payment_deletion_handoff SET next_attempt_at_ms=0
      WHERE changes()>0 AND EXISTS(SELECT 1 FROM payment_withdrawal_work w
        WHERE w.account_id=payment_deletion_handoff.account_id
          AND w.requested_at_ms=payment_deletion_handoff.requested_at_ms
          AND w.stripe_account_id=?1 AND w.livemode=?2 AND w.kind='payment'
          AND json_extract(w.evidence,'$.chargeId')=?3)`)
      .bind(...scope),
  ]);
  if (receipt.meta.changes !== 1) return [];
  const { results } = await db
    .prepare(`SELECT DISTINCT account_id FROM payment_withdrawal_work
    WHERE stripe_account_id=?1 AND livemode=?2 AND kind='payment'
      AND json_extract(evidence,'$.chargeId')=?3 LIMIT 5`)
    .bind(...scope)
    .all<{ account_id: string }>();
  return results.map(({ account_id }) => account_id);
}
