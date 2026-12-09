import { expect, test } from "bun:test";
import {
  hasDuplicateSubscriptions,
  hourMs,
  isCorrelator,
  matchSubscription,
  memberUntilMs,
  paidCoverage,
  readSupporterMemberships,
  supporterMembership,
  webhookSubscriptionId,
  type MatchState,
} from "../src";

const paid = 5 * 24 * hourMs;
const contract = {
  status: "active",
  matchState: "matched" as MatchState,
  paidThroughMs: paid as number | null,
  endedAtMs: null as number | null,
  cancelAtPeriodEnd: false,
};

function expectBoundary(input: Partial<typeof contract>, expected: number) {
  const memberUntil = memberUntilMs({ ...contract, ...input });
  expect(memberUntil).toBe(expected);
  const terms = [{ memberUntilMs: memberUntil, firstPaidAtMs: 10, cancelAtPeriodEnd: false }];
  expect(supporterMembership(terms, true, expected - 1).active).toBe(true);
  expect(supporterMembership(terms, true, expected).active).toBe(false);
  expect(supporterMembership(terms, true, expected + 1).active).toBe(false);
}

test.each(["active", "past_due"])("%s の更新の猶予は24時間", (status) => {
  expectBoundary({ status }, paid + 24 * hourMs);
});

test("解約予約と終了には猶予がなく、即時解約は終了時刻まで", () => {
  expectBoundary({ cancelAtPeriodEnd: true }, paid);
  expectBoundary({ status: "canceled", endedAtMs: paid + 100 }, paid);
  expectBoundary({ status: "canceled", endedAtMs: paid - 100 }, paid - 100);
  expectBoundary({ status: "paused" }, paid);
});

test("初回未払い・未払い確定・照合できない契約の資格は無効", () => {
  expect(memberUntilMs({ ...contract, paidThroughMs: null })).toBeNull();
  for (const status of ["unpaid", "incomplete", "incomplete_expired"])
    expect(memberUntilMs({ ...contract, status })).toBeNull();
  for (const matchState of ["wrong_price", "unmatched", "deleted_account"] as const)
    expect(memberUntilMs({ ...contract, matchState })).toBeNull();
});

test("読み取りは新しい契約の最大期限を使い、退会済みの資格は返さない", async () => {
  const terms = [
    { memberUntilMs: paid + 2, firstPaidAtMs: 10, cancelAtPeriodEnd: false },
    { memberUntilMs: paid, firstPaidAtMs: 1, cancelAtPeriodEnd: true },
  ];
  const states = await readSupporterMemberships(
    { readMembershipTerms: async () => new Map([["active", terms]]) },
    ["active", "deleted", "active"],
    paid + 1,
  );
  expect([...states]).toEqual([
    ["active", { active: true, until: paid + 2, firstPaidAt: 10, cancelAtPeriodEnd: false }],
    ["deleted", { active: false, until: null, firstPaidAt: null, cancelAtPeriodEnd: false }],
  ]);
});

test("照合の分類と支払い済み期間の集計", () => {
  expect(matchSubscription(false, null)).toBe("wrong_price");
  expect(matchSubscription(true, null)).toBe("unmatched");
  expect(matchSubscription(true, { id: "a", deleted: true })).toBe("deleted_account");
  expect(matchSubscription(true, { id: "a", deleted: false })).toBe("matched");
  expect(isCorrelator("v1_" + "a".repeat(43))).toBe(true);
  for (const invalid of ["v2_" + "a".repeat(43), "v1_abc", null])
    expect(isCorrelator(invalid)).toBe(false);
  expect(hasDuplicateSubscriptions(1)).toBe(false);
  expect(hasDuplicateSubscriptions(2)).toBe(true);
  expect(paidCoverage([])).toEqual({ paidThroughMs: null, firstPaidAtMs: null });
  expect(
    paidCoverage([
      { startMs: 2, endMs: 9 },
      { startMs: 1, endMs: 6 },
    ]),
  ).toEqual({
    paidThroughMs: 9,
    firstPaidAtMs: 1,
  });
});

test("対象の7イベントだけから契約IDを取り出す", () => {
  expect(webhookSubscriptionId("checkout.session.completed", { subscription: { id: "sub" } })).toBe(
    "sub",
  );
  for (const type of ["created", "updated", "deleted"])
    expect(webhookSubscriptionId("customer.subscription." + type, { id: "sub" })).toBe("sub");
  for (const type of ["paid", "payment_failed", "payment_action_required"])
    expect(
      webhookSubscriptionId("invoice." + type, {
        parent: { subscription_details: { subscription: "sub" } },
      }),
    ).toBe("sub");
  expect(webhookSubscriptionId("invoice.paid", { subscription: "legacy-sub" })).toBeNull();
  expect(
    webhookSubscriptionId("invoice.paid", {
      parent: { type: "quote_details", subscription_details: { subscription: "sub" } },
    }),
  ).toBeNull();
  expect(webhookSubscriptionId("charge.refunded", { id: "sub" })).toBeNull();
});
