export const hourMs = 60 * 60 * 1000;

export type MatchState = "matched" | "wrong_price" | "unmatched" | "deleted_account" | "missing";
export type SubscriptionState = {
  status: string;
  cancelAtPeriodEnd: boolean;
  endedAtMs: number | null;
};
export type MembershipTerm = {
  memberUntilMs: number | null;
  cancelAtPeriodEnd: boolean;
  firstPaidAtMs: number | null;
};
export type SupporterMembership = {
  active: boolean;
  until: number | null;
  cancelAtPeriodEnd: boolean;
  firstPaidAt: number | null;
};

export function memberUntilMs(
  subscription: SubscriptionState & { matchState: MatchState; paidThroughMs: number | null },
): number | null {
  const { matchState, paidThroughMs, status, cancelAtPeriodEnd, endedAtMs } = subscription;
  if (
    matchState !== "matched" ||
    paidThroughMs === null ||
    status === "unpaid" ||
    status === "incomplete" ||
    status === "incomplete_expired"
  )
    return null;
  const grace =
    (status === "active" || status === "past_due") && !cancelAtPeriodEnd && endedAtMs === null;
  const until = paidThroughMs + (grace ? 24 * hourMs : 0);
  return endedAtMs === null ? until : Math.min(until, endedAtMs);
}

export function supporterMembership(
  terms: readonly MembershipTerm[],
  eligibleAccount: boolean,
  nowMs: number,
): SupporterMembership {
  let longest: MembershipTerm | undefined;
  if (eligibleAccount) {
    for (const term of terms) {
      if (
        term.memberUntilMs !== null &&
        (!longest || term.memberUntilMs > (longest.memberUntilMs ?? -Infinity))
      )
        longest = term;
    }
  }
  const until = longest?.memberUntilMs ?? null;
  return {
    active: until !== null && nowMs < until,
    until,
    cancelAtPeriodEnd: longest?.cancelAtPeriodEnd ?? false,
    firstPaidAt: longest?.firstPaidAtMs ?? null,
  };
}
