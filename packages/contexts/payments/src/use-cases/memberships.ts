import { supporterMembership, type SupporterMembership } from "../domain/membership";
import type { MembershipReader } from "./ports";

export async function readSupporterMemberships(
  reader: MembershipReader,
  accountIds: readonly string[],
  nowMs: number,
): Promise<Map<string, SupporterMembership>> {
  const ids = [...new Set(accountIds)];
  if (!ids.length) return new Map();
  const termsByAccount = await reader.readMembershipTerms(ids);
  return new Map(
    ids.map((id) => {
      const terms = termsByAccount.get(id);
      return [id, supporterMembership(terms ?? [], terms !== undefined, nowMs)];
    }),
  );
}
