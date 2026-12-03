import {
  reconcileAllPayments,
  reconcileDuePayments,
  type PaymentReconciliation,
} from "@tetraboard/context-payments";
import type { PaymentConfig } from "./config";
import { D1PaymentStore } from "./paymentStore";
import {
  advanceScheduledReconciliationRun,
  hasScheduledReconciliationWork,
  getOrStartScheduledReconciliationRun,
} from "./reconciliationRuns";
import { createStripeClient, StripePaymentProcessor } from "./stripe";
import { checkStripeAccountBinding, readStripeAccountRecord } from "./stripeAccountBinding";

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
  const account = await readStripeAccountRecord(db);
  if (!account) {
    console.info("Payment reconciliation", { uninitialized: 1 });
    return;
  }
  const stripe = createStripeClient(config.secretKey);
  const reconciliation = paymentReconciliation(db, config, stripe);
  const modeMatches = account.livemode === Number(config.livemode);
  let dueFailed = false;
  if (modeMatches) {
    const due = await reconcileDuePayments(reconciliation);
    console.info("Payment reconciliation", due);
    dueFailed = due.failed > 0;
  }
  let fullFailed = false;
  if (await hasScheduledReconciliationWork(db, scheduledAt)) {
    const binding = await checkStripeAccountBinding(db, config, stripe);
    if (binding.status !== "matched") throw new Error("Payment reconciliation failed");
    fullFailed = await runScheduledFullReconciliation(db, reconciliation, scheduledAt);
  }
  if (dueFailed || fullFailed) throw new Error("Payment reconciliation failed");
  if (!modeMatches) console.info("Payment reconciliation", { uninitialized: 1 });
}

async function runScheduledFullReconciliation(
  db: D1Database,
  reconciliation: PaymentReconciliation,
  scheduledAt: number,
) {
  const run = await getOrStartScheduledReconciliationRun(db, scheduledAt, reconciliation.now());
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
