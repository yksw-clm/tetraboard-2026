import type { MatchState } from "./membership";

export type PaymentAccount = { id: string; deleted: boolean };
export type PaidPeriod = { startMs: number; endMs: number };
export type PaidCoverage = { paidThroughMs: number | null; firstPaidAtMs: number | null };

export function matchSubscription(hasPrice: boolean, account: PaymentAccount | null): MatchState {
  if (!hasPrice) return "wrong_price";
  if (!account) return "unmatched";
  return account.deleted ? "deleted_account" : "matched";
}

export function isCorrelator(value: unknown): value is string {
  return typeof value === "string" && /^v1_[A-Za-z0-9_-]{43}$/.test(value);
}

export function hasDuplicateSubscriptions(openMatchedCount: number): boolean {
  return openMatchedCount >= 2;
}

export function paidCoverage(
  periods: readonly PaidPeriod[],
  { paidThroughMs, firstPaidAtMs }: PaidCoverage = { paidThroughMs: null, firstPaidAtMs: null },
): PaidCoverage {
  for (const { startMs, endMs } of periods) {
    paidThroughMs = Math.max(endMs, paidThroughMs ?? endMs);
    firstPaidAtMs = Math.min(startMs, firstPaidAtMs ?? startMs);
  }
  return { paidThroughMs, firstPaidAtMs };
}
