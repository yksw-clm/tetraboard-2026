import {
  reconcileAllPayments,
  reconcileDuePayments,
  reconcileSubscription,
  type ReconciliationCursor,
} from "@tetraboard/context-payments";
import type Stripe from "stripe";
import type { PaymentConfig, StripeAccountConfig } from "./config";
import { D1PaymentStore } from "./paymentStore";
import { subscriptionCheckoutEntitlement } from "./checkoutEntitlement";
import { reconciledCheckoutPrice } from "./subscriptionPrice";
import { createStripeClient, stripeReadUnavailable, StripePaymentProcessor } from "./stripe";
import { stripeModeResource, stripeReadResponse, stripeResource } from "./stripeReads";

const canInitialize = `NOT EXISTS(SELECT 1 FROM payment_stripe_accounts)
  AND NOT EXISTS(SELECT 1 FROM payment_subscriptions)
  AND NOT EXISTS(SELECT 1 FROM payment_accounts)
  AND NOT EXISTS(SELECT 1 FROM payment_webhook_events)
  AND NOT EXISTS(SELECT 1 FROM payment_checkout_attempts)
  AND NOT EXISTS(SELECT 1 FROM payment_checkout_sessions)
  AND NOT EXISTS(SELECT 1 FROM payment_cancellation_requests)
  AND NOT EXISTS(SELECT 1 FROM payment_purchase_review_evidence)
  AND NOT EXISTS(SELECT 1 FROM payment_withdrawal_invoices)
  AND NOT EXISTS(SELECT 1 FROM payment_deletion_handoff)
  AND NOT EXISTS(SELECT 1 FROM payment_withdrawal_work)
  AND NOT EXISTS(SELECT 1 FROM payment_withdrawal_refunds)
  AND NOT EXISTS(SELECT 1 FROM payment_withdrawal_reviews)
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
  const price = stripeReadResponse(
    await stripe.prices.retrieve(config.priceId),
    stripeModeResource,
  );
  return price.id === config.priceId && price.livemode === config.livemode;
}

const verifiedStripeConnection = Symbol();

export type MatchedStripeAccountBinding = {
  readonly status: "matched";
  readonly accountId: string;
  readonly livemode: boolean;
  readonly db: D1Database;
  readonly [verifiedStripeConnection]: {
    readonly stripe: Stripe;
    readonly config: PaymentConfig;
  };
};

type StripeAccountBindingFailure =
  | { status: "mismatch" }
  | { status: "unavailable"; transient: boolean };
type StripeAccountBinding = MatchedStripeAccountBinding | StripeAccountBindingFailure;

export async function checkStripeAccountBinding(
  db: D1Database,
  config: PaymentConfig,
  stripe: Stripe,
): Promise<StripeAccountBinding> {
  try {
    const accountId = await readRecordedStripeAccount(db, config.livemode);
    if (!accountId || !(await stripePriceMatches(stripe, config))) return { status: "mismatch" };

    const account = stripeReadResponse(await stripe.accounts.retrieve(null), stripeResource);
    if (account.id !== accountId) return { status: "mismatch" };
    return {
      status: "matched",
      accountId,
      livemode: config.livemode,
      db,
      [verifiedStripeConnection]: { stripe, config },
    };
  } catch (error) {
    return { status: "unavailable", transient: stripeReadUnavailable(error) };
  }
}

export function stripeAccountBindingFailureCounts({ status }: StripeAccountBindingFailure) {
  return status === "mismatch" ? { bindingMismatch: 1 } : { bindingUnavailable: 1 };
}

export function createPaymentReconciler(binding: MatchedStripeAccountBinding) {
  const { stripe, config } = binding[verifiedStripeConnection];
  const reconciliation = {
    store: new D1PaymentStore(binding.db, config.correlationSecret, binding),
    processor: new StripePaymentProcessor(
      stripe,
      config.priceId,
      async (subscription, budget, lease) => {
        if (subscription.livemode !== binding.livemode)
          throw new Error("Unexpected Stripe subscription mode");
        const decision = await subscriptionCheckoutEntitlement(
          { ...binding, stripe, config },
          subscription,
          budget,
          lease,
        );
        return {
          ...decision,
          priceId:
            decision.priceId ??
            (await reconciledCheckoutPrice(
              binding.db,
              binding.accountId,
              binding.livemode,
              subscription.id,
            )) ??
            undefined,
        };
      },
    ),
    now: Date.now,
  };
  return {
    reconcileSubscription: (id: string) => reconcileSubscription(reconciliation, id),
    reconcileDuePayments: (ids: readonly string[]) => reconcileDuePayments(reconciliation, ids),
    reconcileAllPayments: (cursor: ReconciliationCursor, limit?: number) =>
      reconcileAllPayments(reconciliation, cursor, limit),
  };
}

export async function recordStripeAccount(
  db: D1Database,
  config: StripeAccountConfig,
  accountId: string,
) {
  if (!(await db.prepare(`SELECT 1 WHERE ${canInitialize}`).first())) return false;
  const stripe = createStripeClient(config.secretKey);
  const account = stripeReadResponse(await stripe.accounts.retrieve(null), stripeResource);
  if (account.id !== accountId || !(await stripePriceMatches(stripe, config))) return false;

  // 検証中に別の初期化や復元が進んだときも、同じ条件で拒みます。
  const result = await db
    .prepare(`INSERT INTO payment_stripe_accounts (id, account_id, livemode, recorded_at_ms)
      SELECT 1, ?, ?, ? WHERE ${canInitialize}`)
    .bind(accountId, Number(config.livemode), Date.now())
    .run();
  return result.meta.changes === 1;
}
