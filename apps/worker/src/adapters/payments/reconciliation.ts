import {
  reconcileAllPayments,
  reconcileDuePayments,
  type PaymentReconciliation,
} from "@tetraboard/context-payments";
import type { PaymentConfig } from "./config";
import { D1PaymentStore } from "./paymentStore";
import {
  advanceScheduledReconciliationRun,
  readScheduledReconciliationRun,
} from "./reconciliationRuns";
import { createStripeClient, StripePaymentProcessor } from "./stripe";
import { readRecordedStripeAccount } from "./stripeAccountBinding";

export function paymentReconciliation(
  db: D1Database,
  config: PaymentConfig,
  client = createStripeClient(config.secretKey),
): PaymentReconciliation {
  return {
    store: new D1PaymentStore(db, config.correlationSecret),
    processor: new StripePaymentProcessor(client, config.priceId),
    now: Date.now,
  };
}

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
  if (!(await readRecordedStripeAccount(db, config.livemode))) {
    console.info("Payment reconciliation", { uninitialized: 1 });
    return;
  }
  const reconciliation = paymentReconciliation(db, config);
  const due = await reconcileDuePayments(reconciliation);
  console.info("Payment reconciliation", due);
  const fullFailed = await runScheduledFullReconciliation(db, reconciliation, scheduledAt);
  if (due.failed > 0 || fullFailed) throw new Error("Payment reconciliation failed");
}

async function runScheduledFullReconciliation(
  db: D1Database,
  reconciliation: PaymentReconciliation,
  scheduledAt: number,
) {
  const run = await readScheduledReconciliationRun(db, scheduledAt, reconciliation.now());
  if (!run) return false;
  const { nextCursor, ...counts } = await reconcileAllPayments(reconciliation, {
    phase: run.phase,
    after: run.after,
  });
  console.info("Full payment reconciliation", counts);
  if (!counts.listFailed)
    await advanceScheduledReconciliationRun(db, run, nextCursor, reconciliation.now());
  return counts.failed > 0 || counts.listFailed > 0;
}
