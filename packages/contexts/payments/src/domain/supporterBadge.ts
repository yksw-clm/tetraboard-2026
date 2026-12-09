import { hourMs } from "./membership";
import type { PaidPeriod } from "./subscription";

export type BadgePaymentPeriod = PaidPeriod & { initial: boolean };
export type BadgeHistory = {
  startMs: number | null;
  untilMs: number | null;
  deniedAtMs: number | null;
  grace: PaidPeriod[];
};

const maxGraceMs = 24 * hourMs;
const jstOffsetMs = 9 * hourMs;

export function supporterBadgeMonths(startMs: number, nowMs: number) {
  if (nowMs < startMs) return null;
  const start = new Date(startMs + jstOffsetMs);
  const now = new Date(nowMs + jstOffsetMs);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(now.getTime())) return null;
  const months =
    (now.getUTCFullYear() - start.getUTCFullYear()) * 12 + now.getUTCMonth() - start.getUTCMonth();
  const anniversary = new Date(start);
  anniversary.setUTCFullYear(now.getUTCFullYear(), now.getUTCMonth() + 1, 0);
  anniversary.setUTCDate(Math.min(start.getUTCDate(), anniversary.getUTCDate()));
  return months - Number(now < anniversary);
}

function coverage(periods: PaidPeriod[], grace: PaidPeriod[]) {
  const ends = new Set(periods.map(({ endMs }) => endMs));
  const windows = [...periods, ...grace.filter(({ startMs }) => ends.has(startMs))];
  windows.sort((a, b) => a.startMs - b.startMs);
  const ranges: PaidPeriod[] = [];
  for (const window of windows) {
    const previous = ranges.at(-1);
    if (previous && window.startMs <= previous.endMs)
      previous.endMs = Math.max(previous.endMs, window.endMs);
    else ranges.push({ ...window });
  }
  return ranges;
}

type BadgeEvidence = {
  periods: BadgePaymentPeriod[];
  previous: BadgeHistory | null;
  paidThroughMs: number;
  memberUntilMs: number;
  createdAtMs: number | null;
  observedUnpaidAtMs: number | null;
  installedAtMs: number;
  nowMs: number;
};

function witnessedGrace({ previous, paidThroughMs, memberUntilMs, nowMs }: BadgeEvidence) {
  const grace = [...(previous?.grace ?? [])];
  // A current Stripe status cannot establish that a previous grace window was granted.
  if (nowMs <= paidThroughMs && memberUntilMs > paidThroughMs) {
    const index = grace.findIndex(({ startMs }) => startMs === paidThroughMs);
    if (index !== -1) grace.splice(index, 1);
    grace.push({ startMs: paidThroughMs, endMs: memberUntilMs });
  }
  return grace;
}

function establishStart(
  evidence: BadgeEvidence,
  current: PaidPeriod,
  earlier: PaidPeriod | undefined,
) {
  const { periods, previous, createdAtMs, observedUnpaidAtMs, installedAtMs, nowMs } = evidence;
  const oldStart = previous?.startMs ?? null;
  if (oldStart !== null && current.startMs <= oldStart) return oldStart;
  if (
    previous?.untilMs != null &&
    current.startMs > previous.untilMs &&
    earlier?.endMs === previous.untilMs
  )
    return current.startMs;
  const earlierPaidEnd = periods.reduce(
    (end, period) => (period.endMs <= current.startMs ? Math.max(end, period.endMs) : end),
    -Infinity,
  );
  const initial = periods.some(
    (period) =>
      period.initial &&
      period.startMs === current.startMs &&
      createdAtMs !== null &&
      createdAtMs >= installedAtMs &&
      createdAtMs <= period.startMs,
  );
  const coveredFromStart = periods.some(
    (period) => period.startMs === current.startMs && nowMs < period.endMs,
  );
  const firstAfterObservedUnpaid =
    observedUnpaidAtMs !== null && current.startMs >= observedUnpaidAtMs;
  if (
    current.startMs >= installedAtMs &&
    coveredFromStart &&
    Number.isFinite(earlierPaidEnd) &&
    earlierPaidEnd + maxGraceMs < current.startMs
  )
    return current.startMs;
  return !earlier && oldStart === null && (initial || firstAfterObservedUnpaid)
    ? current.startMs
    : null;
}

export function confirmBadgeHistory(evidence: BadgeEvidence): BadgeHistory | null {
  const { periods, previous, memberUntilMs, nowMs } = evidence;
  const grace = witnessedGrace(evidence);
  const ranges = coverage(periods, grace);
  const index = ranges.findIndex(({ endMs }) => nowMs < endMs);
  const current = ranges[index];
  if (!current || nowMs >= memberUntilMs) return null;
  let startMs: number | null;
  if (previous?.deniedAtMs != null) {
    if (!periods.some(({ startMs, endMs }) => startMs <= nowMs && nowMs < endMs)) return null;
    startMs = nowMs;
  } else {
    if (
      nowMs < current.startMs &&
      previous?.startMs != null &&
      previous.startMs !== current.startMs
    )
      return null;
    startMs = establishStart(evidence, current, ranges[index - 1]);
  }

  return {
    startMs,
    untilMs: Math.min(current.endMs, memberUntilMs),
    deniedAtMs: null,
    grace: grace.filter(
      ({ startMs: at, endMs }) => at >= (startMs ?? current.startMs) && endMs > current.startMs,
    ),
  };
}
