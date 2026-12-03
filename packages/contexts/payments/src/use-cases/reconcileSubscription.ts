import { hourMs, memberUntilMs } from "../domain/membership";
import { isCorrelator, matchSubscription, paidCoverage } from "../domain/subscription";
import type { PaymentProcessor, PaymentStore, SavedSubscription } from "./ports";

export type PaymentReconciliation = {
  store: PaymentStore;
  processor: PaymentProcessor;
  now: () => number;
};

export type ReconciliationResult = { saved: SavedSubscription | null; failed: boolean };

async function readSnapshot({ store, processor }: PaymentReconciliation, id: string) {
  const subscription = await processor.readSubscription(id);
  const periods = await processor.readPaidPeriods(id);
  const { hasPrice, correlator, ...state } = subscription;
  const account =
    hasPrice && isCorrelator(correlator) ? await store.findPaymentAccount(correlator) : null;
  const matchState = matchSubscription(hasPrice, account);
  const coverage = paidCoverage(periods);
  return {
    ...state,
    ...coverage,
    accountId: account?.id ?? null,
    correlator: account ? correlator : null,
    matchState,
    memberUntilMs: memberUntilMs({ ...state, ...coverage, matchState }),
  };
}

function retryDelayMs(attempts: number): number {
  return Math.min(hourMs, 60_000 * 2 ** Math.min(attempts, 6));
}

export async function reconcileSubscription(
  reconciliation: PaymentReconciliation,
  id: string,
): Promise<ReconciliationResult> {
  const { store, now } = reconciliation;
  let saved: SavedSubscription | null = null;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const lease = await store.claimSubscription(id, now());
      if (!lease) break;
      try {
        const snapshot = await readSnapshot(reconciliation, id);
        const result = await store.saveSubscription(id, lease, snapshot, now());
        if (!result) break;
        saved = result;
        if (!saved.pending) break;
      } catch {
        const failedAt = now();
        await store.failSubscription(id, lease, failedAt, failedAt + retryDelayMs(lease.attempts));
        return { saved, failed: true };
      }
    }
    return { saved, failed: false };
  } catch {
    return { saved, failed: true };
  }
}
