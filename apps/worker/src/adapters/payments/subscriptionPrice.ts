export async function reconciledCheckoutPrice(
  db: D1Database,
  accountId: string,
  livemode: boolean,
  subscriptionId: string,
) {
  const { results } = await db
    .prepare(`SELECT DISTINCT price_id FROM payment_checkout_sessions
    WHERE stripe_account_id=? AND livemode=? AND subscription_id=? AND status='complete'
      AND verified=1 AND price_id IS NOT NULL LIMIT 2`)
    .bind(accountId, Number(livemode), subscriptionId)
    .all<{ price_id: string }>();
  if (results.length > 1) throw new Error("Ambiguous supporter price");
  return results[0]?.price_id ?? null;
}
