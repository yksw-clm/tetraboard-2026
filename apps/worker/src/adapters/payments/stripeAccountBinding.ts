import type Stripe from "stripe";
import type { StripeAccountConfig } from "./config";
import { createStripeClient } from "./stripe";

const canInitialize = `NOT EXISTS(SELECT 1 FROM payment_stripe_accounts)
  AND NOT EXISTS(SELECT 1 FROM payment_subscriptions)
  AND NOT EXISTS(SELECT 1 FROM payment_accounts)
  AND NOT EXISTS(SELECT 1 FROM payment_webhook_events)
  AND NOT EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='restoring')`;

export function readStripeAccountRecord(db: D1Database) {
  return db
    .prepare("SELECT account_id AS accountId, livemode FROM payment_stripe_accounts WHERE id=1")
    .first<{ accountId: string; livemode: number }>();
}

export async function readRecordedStripeAccount(db: D1Database, livemode: boolean) {
  const record = await readStripeAccountRecord(db);
  return record?.livemode === Number(livemode) ? record.accountId : null;
}

async function stripePriceMatches(stripe: Stripe, config: StripeAccountConfig) {
  const price = await stripe.prices.retrieve(config.priceId);
  return price.id === config.priceId && price.livemode === config.livemode;
}

type StripeAccountBinding =
  | { status: "matched"; accountId: string }
  | { status: "mismatch" | "unavailable" };

export async function checkStripeAccountBinding(
  db: D1Database,
  config: StripeAccountConfig,
  stripe: Stripe,
): Promise<StripeAccountBinding> {
  try {
    const accountId = await readRecordedStripeAccount(db, config.livemode);
    if (!accountId || !(await stripePriceMatches(stripe, config))) return { status: "mismatch" };

    const account = await stripe.accounts.retrieve(null);
    return account.id === accountId ? { status: "matched", accountId } : { status: "mismatch" };
  } catch {
    return { status: "unavailable" };
  }
}

export async function recordStripeAccount(
  db: D1Database,
  config: StripeAccountConfig,
  accountId: string,
) {
  if (!(await db.prepare(`SELECT 1 WHERE ${canInitialize}`).first())) return false;
  const stripe = createStripeClient(config.secretKey);
  const account = await stripe.accounts.retrieve(null);
  if (account.id !== accountId || !(await stripePriceMatches(stripe, config))) return false;

  // 検証中に別の初期化や復元が進んだときも、同じ条件で拒みます。
  const result = await db
    .prepare(`INSERT INTO payment_stripe_accounts (id, account_id, livemode, recorded_at_ms)
      SELECT 1, ?, ?, ? WHERE ${canInitialize}`)
    .bind(accountId, Number(config.livemode), Date.now())
    .run();
  return result.meta.changes === 1;
}
