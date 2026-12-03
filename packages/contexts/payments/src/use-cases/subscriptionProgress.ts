import type { PaidCoverage } from "../domain/subscription";

export type SubscriptionProgress = PaidCoverage & {
  generation: number | null;
  latestInvoiceCreated: number | null;
  historyAfter: string | null;
  historyComplete: boolean;
  recentAfter: string | null;
  recentNewestCreated: number | null;
  recentComplete: boolean;
  accountAfter: string | null;
  accountCorrelator: string | null;
};

export function startSubscriptionProgress(
  previous: SubscriptionProgress | null,
  generation: number,
  coverage: PaidCoverage,
): SubscriptionProgress {
  if (previous && previous.generation !== null) return previous;
  return {
    paidThroughMs: coverage.paidThroughMs,
    firstPaidAtMs: coverage.firstPaidAtMs,
    generation,
    latestInvoiceCreated: previous?.latestInvoiceCreated ?? null,
    historyAfter: previous?.historyAfter ?? null,
    historyComplete: previous?.historyComplete ?? false,
    recentAfter: null,
    recentNewestCreated: null,
    recentComplete:
      previous?.historyComplete !== true && (previous?.latestInvoiceCreated ?? null) === null,
    accountAfter: null,
    accountCorrelator: null,
  };
}
