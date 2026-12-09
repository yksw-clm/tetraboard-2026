import { hourMs, memberUntilMs } from "../domain/membership";
import { isCorrelator, matchSubscription } from "../domain/subscription";
import { PaymentReconciliationError } from "./paymentReconciliationError";
import type {
  PaymentProcessor,
  PaymentStore,
  SavedSubscription,
  StripeSubscription,
  SubscriptionLease,
} from "./ports";
import {
  ReconciliationBudgetExceeded,
  requireReconciliationBudget,
  subscriptionReconciliationBudgetMs,
  type ReconciliationBudget,
} from "./reconciliationBudget";
import { scanSubscriptionInvoices } from "./scanSubscriptionInvoices";
import { startSubscriptionProgress, type SubscriptionProgress } from "./subscriptionProgress";

export type PaymentReconciliation = {
  store: Omit<PaymentStore, "recordWebhook">;
  processor: PaymentProcessor;
  now: () => number;
};

export type ReconciliationResult = { saved: SavedSubscription | null; failed: boolean };

const accountPageSize = 500;
const accountScanLimit = 2000;
const continuationDelayMs = 60_000;

async function findAccount(
  store: Omit<PaymentStore, "recordWebhook">,
  correlator: string,
  progress: SubscriptionProgress,
  budget: ReconciliationBudget,
) {
  requireReconciliationBudget(budget);
  const direct = await store.findPaymentAccount(correlator);
  if (direct) return direct;
  if (progress.accountCorrelator !== correlator) {
    progress.accountCorrelator = correlator;
    progress.accountAfter = null;
  }
  for (let scanned = 0; scanned < accountScanLimit; scanned += accountPageSize) {
    requireReconciliationBudget(budget);
    const page = await store.scanPaymentAccounts(
      correlator,
      progress.accountAfter,
      accountPageSize,
    );
    if (page.account || page.nextAfter === null) return page.account;
    progress.accountAfter = page.nextAfter;
  }
  throw new ReconciliationBudgetExceeded();
}

async function readSnapshot(
  { store, processor, now }: PaymentReconciliation,
  id: string,
  progress: SubscriptionProgress,
  budget: ReconciliationBudget,
  subscription: Awaited<ReturnType<PaymentProcessor["readSubscription"]>>,
  lease: SubscriptionLease,
) {
  const { hasPrice, correlator, supporterPriceId, ...state } = subscription;
  const record = store.recordPaidSubscriptionInvoice?.bind(store);
  const recordBadge = store.recordBadgePaymentPeriods?.bind(store);
  const badgeScan = progress.badgeScan;
  const livemode = subscription.livemode;
  await scanSubscriptionInvoices(
    {
      processor,
      subscriptionId: id,
      priceId: supporterPriceId,
      budget,
      badgeScope:
        recordBadge && badgeScan && hasPrice && isCorrelator(correlator) && livemode !== undefined
          ? {
              customerId: subscription.stripeCustomerId,
              livemode,
              record: (periods) =>
                recordBadge(id, lease, subscription, lease.token, periods, now()),
            }
          : undefined,
      recordPaidInvoice:
        record && hasPrice && isCorrelator(correlator)
          ? (invoice) => record(id, lease, subscription, invoice, now())
          : undefined,
    },
    progress,
  );
  const account =
    hasPrice && isCorrelator(correlator)
      ? await findAccount(store, correlator, progress, budget)
      : null;
  const matchState = matchSubscription(hasPrice, account);
  const { paidThroughMs, firstPaidAtMs } = progress;
  return {
    ...state,
    paidThroughMs,
    firstPaidAtMs,
    accountId: account?.id ?? null,
    correlator: account ? correlator : null,
    matchState,
    supporterPriceId: hasPrice ? supporterPriceId : null,
    badgeScan: badgeScan && {
      scanIds: [...badgeScan.checkpoints, lease.token],
      invalid: badgeScan.invalid,
      createdAtMs: subscription.createdAtMs ?? null,
    },
    memberUntilMs:
      state.checkoutConsent === "pending" || state.checkoutConsent === "unverified"
        ? null
        : memberUntilMs({ ...state, paidThroughMs, matchState }),
  };
}

function retryDelayMs(attempts: number): number {
  return Math.min(hourMs, 60_000 * 2 ** Math.min(attempts, 6));
}

function startBadgeScan(
  progress: SubscriptionProgress,
  subscription: StripeSubscription,
): SubscriptionProgress {
  const identity = JSON.stringify([
    subscription.livemode,
    subscription.stripeCustomerId,
    subscription.correlator,
    subscription.supporterPriceId,
  ]);
  if (progress.badgeScan?.identity === identity && Array.isArray(progress.badgeScan.checkpoints))
    return progress;
  return {
    ...startSubscriptionProgress(null, progress.generation),
    badgeScan: { checkpoints: [], identity, invalid: false },
  };
}

async function reconcileWithLease(
  reconciliation: PaymentReconciliation,
  id: string,
  lease: SubscriptionLease,
  budget: ReconciliationBudget,
): Promise<SavedSubscription | "checkpointed" | "failed" | null> {
  const { store, now } = reconciliation;
  let progress = startSubscriptionProgress(lease.progress, lease.generation);
  try {
    const subscription = await reconciliation.processor.readSubscription(id, budget, lease);
    if (!(await store.restrictSubscription(id, lease, subscription, now()))) return null;
    if (store.recordBadgePaymentPeriods) progress = startBadgeScan(progress, subscription);
    const snapshot = await readSnapshot(reconciliation, id, progress, budget, subscription, lease);
    return await store.saveSubscription(id, lease, snapshot, now());
  } catch (error) {
    const stoppedAt = now();
    if (error instanceof ReconciliationBudgetExceeded) {
      // Later attempts can reuse periods only after this checkpoint commits.
      progress.badgeScan?.checkpoints.push(lease.token);
      const checkpointed = await store.checkpointSubscription(
        id,
        lease,
        progress,
        stoppedAt,
        stoppedAt + continuationDelayMs,
      );
      return checkpointed ? "checkpointed" : null;
    }
    const reason = error instanceof PaymentReconciliationError ? error.kind : "other";
    const failed = await store.failSubscription(
      id,
      lease,
      reason,
      stoppedAt,
      stoppedAt + retryDelayMs(lease.attempts),
    );
    return failed ? "failed" : null;
  }
}

export async function reconcileSubscription(
  reconciliation: PaymentReconciliation,
  id: string,
): Promise<ReconciliationResult> {
  const { store, now } = reconciliation;
  const deadline = now() + subscriptionReconciliationBudgetMs;
  const budget = { remainingMs: () => deadline - now() };
  let saved: SavedSubscription | null = null;
  try {
    for (let attempt = 0; attempt < 3 && budget.remainingMs() > 0; attempt++) {
      const lease = await store.claimSubscription(id, now());
      if (!lease) break;
      const result = await reconcileWithLease(reconciliation, id, lease, budget);
      if (result === "failed") return { saved, failed: true };
      if (result === "checkpointed") break;
      if (!result) {
        if (await store.releaseSupersededSubscription(id, lease, now())) continue;
        break;
      }
      saved = result;
      if (!saved.pending) break;
    }
    return { saved, failed: false };
  } catch {
    return { saved, failed: true };
  }
}
