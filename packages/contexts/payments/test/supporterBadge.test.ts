import { expect, test } from "bun:test";
import { confirmBadgeHistory, supporterBadgeMonths } from "../src";

test.each([
  ["2030-01-31T10:20:30+09:00", "2030-02-28T10:20:29.999+09:00", 0],
  ["2030-01-31T10:20:30+09:00", "2030-02-28T10:20:30+09:00", 1],
  ["2030-01-31T10:20:30+09:00", "2030-03-30T10:20:30+09:00", 1],
  ["2030-01-31T10:20:30+09:00", "2030-03-31T10:20:30+09:00", 2],
  ["2032-01-31T00:20:30+09:00", "2032-02-29T00:20:29.999+09:00", 0],
  ["2032-01-31T00:20:30+09:00", "2032-02-29T00:20:30+09:00", 1],
  ["2032-02-29T00:20:30+09:00", "2033-02-28T00:20:30+09:00", 12],
  ["2030-12-31T01:00:00+09:00", "2031-01-31T01:00:00+09:00", 1],
  ["2030-01-01T00:00:00+09:00", "2040-04-01T00:00:00+09:00", 123],
  ["2030-01-01T00:00:00+09:00", "2029-12-31T23:59:59.999+09:00", null],
  ["2030-01-01T00:00:00+09:00", "2030-01-01T00:00:00+09:00", 0],
] as const)("日本時間 %s から %s までの満了月数", (start, now, expected) => {
  expect(supporterBadgeMonths(Date.parse(start), Date.parse(now))).toBe(expected);
});

test.each([0, 1])("確認した猶予の終端から %d ms 差の支払いで連続を判断する", (gap) => {
  const startMs = Date.parse("2032-01-31T00:20:30+09:00");
  const paidEnd = Date.parse("2032-02-29T00:20:30+09:00");
  const graceEnd = paidEnd + 86_400_000;
  const paidAt = graceEnd + gap;
  const endMs = Date.parse("2032-03-31T00:20:30+09:00");
  expect(
    confirmBadgeHistory({
      periods: [
        { startMs, endMs: paidEnd, initial: true },
        { startMs: paidAt, endMs, initial: false },
      ],
      previous: {
        startMs,
        untilMs: graceEnd,
        deniedAtMs: null,
        grace: [{ startMs: paidEnd, endMs: graceEnd }],
      },
      paidThroughMs: endMs,
      memberUntilMs: endMs,
      createdAtMs: startMs,
      observedUnpaidAtMs: null,
      installedAtMs: startMs - 1,
      nowMs: paidAt,
    })?.startMs,
  ).toBe(gap === 0 ? startMs : paidAt);
});
