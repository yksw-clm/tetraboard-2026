import { dueReconciliationLimit, hourMs } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import type { PaymentConfig } from "./config";
import { D1PaymentStore } from "./paymentStore";
import {
  advanceScheduledReconciliationRun,
  hasScheduledReconciliationWork,
  getOrStartScheduledReconciliationRun,
} from "./reconciliationRuns";
import { createStripeClient } from "./stripe";
import {
  checkStripeAccountBinding,
  createPaymentReconciler,
  readStripeAccountRecord,
  stripeAccountBindingFailureCounts,
  type MatchedStripeAccountBinding,
} from "./stripeAccountBinding";

const webhookReceiptRetentionMs = 30 * 24 * hourMs;

export async function maintainConfiguredPayments(
  env: Pick<Env, "APP_DB" | "PAYMENT_ACCOUNT_SETUP_ID">,
  config: PaymentConfig | null,
  scheduledAt?: number,
) {
  if (env.PAYMENT_ACCOUNT_SETUP_ID) {
    console.info("Payment reconciliation", { setupInProgress: 1 });
    return;
  }
  if (config) await maintainPayments(env.APP_DB, config, scheduledAt);
}

export async function maintainPayments(
  db: D1Database,
  config: PaymentConfig,
  scheduledAt = Date.now(),
) {
  const account = await readStripeAccountRecord(db);
  if (!account) {
    console.info("Payment reconciliation", { uninitialized: 1 });
    return;
  }

  const now = Date.now();
  const store: Pick<D1PaymentStore, "listDueSubscriptions" | "purgeWebhookEvents"> =
    new D1PaymentStore(db, config.correlationSecret);
  const dueIds = await store.listDueSubscriptions(now, dueReconciliationLimit);
  const hasFullWork = await hasScheduledReconciliationWork(db, scheduledAt);
  const modeMatches = account.livemode === Number(config.livemode);
  if (!dueIds.length && !hasFullWork) {
    const counts = modeMatches
      ? { scanned: 0, purged: await store.purgeWebhookEvents(now - webhookReceiptRetentionMs) }
      : { uninitialized: 1 };
    console.info("Payment reconciliation", counts);
    return;
  }

  const stripe = createStripeClient(config.secretKey);
  const binding = await checkStripeAccountBinding(db, config, stripe);
  if (binding.status !== "matched") {
    console.info("Payment reconciliation", stripeAccountBindingFailureCounts(binding));
    if (modeMatches) await store.purgeWebhookEvents(now - webhookReceiptRetentionMs);
    throw new Error("Payment reconciliation failed");
  }

  const reconciler = createPaymentReconciler(binding);
  const due = await reconciler.reconcileDuePayments(dueIds);
  const purged = await store.purgeWebhookEvents(now - webhookReceiptRetentionMs);
  console.info("Payment reconciliation", { ...due, purged });
  const fullFailed =
    hasFullWork && (await runScheduledFullReconciliation(binding, reconciler, scheduledAt));
  if (due.failed > 0 || fullFailed) throw new Error("Payment reconciliation failed");
}

export async function reconcileReceivedPaymentWebhook(
  db: D1Database,
  config: PaymentConfig,
  stripe: Stripe,
  id: string,
) {
  const binding = await checkStripeAccountBinding(db, config, stripe);
  if (binding.status !== "matched") {
    console.info("Payment webhook reconciliation", stripeAccountBindingFailureCounts(binding));
    return;
  }

  const { failed } = await createPaymentReconciler(binding).reconcileSubscription(id);
  if (failed) console.info("Payment webhook reconciliation", { failed: 1 });
}

async function runScheduledFullReconciliation(
  { db }: MatchedStripeAccountBinding,
  reconciler: ReturnType<typeof createPaymentReconciler>,
  scheduledAt: number,
) {
  const run = await getOrStartScheduledReconciliationRun(db, scheduledAt, Date.now());
  if (!run) return false;
  const { nextCursor, ...counts } = await reconciler.reconcileAllPayments({
    phase: run.phase,
    after: run.after,
  });
  console.info("Full payment reconciliation", counts);
  if (!counts.listFailed) await advanceScheduledReconciliationRun(db, run, nextCursor, Date.now());
  return counts.failed > 0 || counts.listFailed > 0;
}
