import { hourMs } from "../domain/membership";
import { hasDuplicateSubscriptions } from "../domain/subscription";
import {
  reconcileSubscription,
  type PaymentReconciliation,
  type ReconciliationResult,
} from "./reconcileSubscription";

export type ReconciliationCursor = {
  phase: "stripe" | "known";
  after: string | null;
};

export const fullReconciliationLimit = 100;
export const fullReconciliationTimeLimitMs = 5 * 60_000;

function reconciliationCounts() {
  return {
    scanned: 0,
    reconciled: 0,
    failed: 0,
    deferred: 0,
    skipped: 0,
    unmatched: 0,
    unmatchedOpen: 0,
    wrong_price: 0,
    deleted_account: 0,
    missing: 0,
    duplicates: 0,
    limitReached: 0,
  };
}

type ReconciliationCounts = ReturnType<typeof reconciliationCounts>;

function countResult(
  counts: ReconciliationCounts,
  duplicateAccounts: Set<string>,
  result: ReconciliationResult | "skipped" | null,
) {
  counts.scanned++;
  if (!result) {
    counts.failed++;
    return;
  }
  if (result === "skipped") {
    counts.skipped++;
    return;
  }
  const { saved, failed } = result;
  if (failed) counts.failed++;
  if (!saved || saved.pending) {
    if (!failed) counts.deferred++;
    return;
  }
  counts.reconciled++;
  if (saved.matchState !== "matched") counts[saved.matchState]++;
  if (saved.matchState === "unmatched" && saved.open) counts.unmatchedOpen++;
  if (saved.accountId && hasDuplicateSubscriptions(saved.openMatchedCount)) {
    duplicateAccounts.add(saved.accountId);
    counts.duplicates = duplicateAccounts.size;
  }
}

async function requestAndReconcile(
  reconciliation: PaymentReconciliation,
  id: string,
  source?: ReconciliationCursor["phase"],
): Promise<ReconciliationResult | "skipped" | null> {
  try {
    if (!(await reconciliation.store.requestReconciliation(id, reconciliation.now(), source)))
      return "skipped";
  } catch {
    return null;
  }
  return reconcileSubscription(reconciliation, id);
}

export async function reconcileDuePayments(reconciliation: PaymentReconciliation) {
  const counts = reconciliationCounts();
  const duplicateAccounts = new Set<string>();
  const nowMs = reconciliation.now();
  const ids = await reconciliation.store.listDueSubscriptions(nowMs, 25);
  for (const id of ids)
    countResult(counts, duplicateAccounts, await requestAndReconcile(reconciliation, id));
  const purged = await reconciliation.store.purgeWebhookEvents(nowMs - 30 * 24 * hourMs);
  return { ...counts, purged };
}

export async function reconcileAllPayments(
  reconciliation: PaymentReconciliation,
  cursor: ReconciliationCursor = { phase: "stripe", after: null },
  limit = fullReconciliationLimit,
) {
  const counts = { ...reconciliationCounts(), listFailed: 0, requestFailed: 0 };
  const duplicateAccounts = new Set<string>();
  const deadline = reconciliation.now() + fullReconciliationTimeLimitMs;
  const { phase, after } = cursor;
  let lastId = after;
  const ids =
    phase === "stripe"
      ? reconciliation.processor.listSubscriptionIds(after)
      : reconciliation.store.listKnownSubscriptionIds(after);
  try {
    for await (const id of ids) {
      if (counts.scanned >= limit || reconciliation.now() >= deadline)
        return { ...counts, limitReached: 1, nextCursor: { phase, after: lastId } };

      const result = await requestAndReconcile(reconciliation, id, phase);
      countResult(counts, duplicateAccounts, result);
      if (!result) return { ...counts, requestFailed: 1, nextCursor: { phase, after: lastId } };
      lastId = id;
      // 次のページを Stripe から要求する前に、経過時間を確認します。
      if (reconciliation.now() >= deadline)
        return { ...counts, limitReached: 1, nextCursor: { phase, after: lastId } };
    }
  } catch {
    return { ...counts, failed: counts.failed + 1, listFailed: 1, nextCursor: cursor };
  }
  const nextCursor: ReconciliationCursor | null =
    phase === "stripe" ? { phase: "known", after: null } : null;
  return { ...counts, nextCursor };
}
