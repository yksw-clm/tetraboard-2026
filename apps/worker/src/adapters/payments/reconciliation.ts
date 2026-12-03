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

export async function maintainPayments(
  db: D1Database,
  config: PaymentConfig,
  scheduledAt = Date.now(),
) {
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
  const { nextCursor, ...counts } = await reconcileAllPayments(reconciliation, run.cursor);
  console.info("Full payment reconciliation", counts);
  const finished = !counts.limitReached && !counts.requestFailed && !counts.listFailed;
  if (!counts.listFailed && (nextCursor !== null || finished))
    await advanceScheduledReconciliationRun(db, run, nextCursor, reconciliation.now());
  return counts.failed > 0 || counts.listFailed > 0;
}
