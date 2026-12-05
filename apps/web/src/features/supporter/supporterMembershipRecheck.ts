import type { BoardFocusRecheck, BoardHistory, SupporterSession } from "../account/useAccount";

export const membershipRequestTimeoutMs = 10_000;

const focusRechecks = new WeakMap<SupporterSession, BoardFocusRecheck>();
export const supporterMembershipInvalidators = new WeakMap<SupporterSession, () => void>();

export function beginSupporterFocusRecheck(session: SupporterSession, deadline: number) {
  const recheck = focusRechecks.get(session) ?? { session, deadline };
  focusRechecks.set(session, recheck);
  supporterMembershipInvalidators.get(session)?.();
  return recheck;
}

export function finishSupporterFocusRecheck(session: SupporterSession) {
  focusRechecks.delete(session);
}

export function boardHistoryMembershipDeadline(history: BoardHistory | undefined) {
  const check = history?.membership;
  if (!check || history.hidden || check.finished) return undefined;
  return (check.deadline ??= performance.now() + membershipRequestTimeoutMs);
}
