import {
  readSupporterMemberships,
  type MembershipReader,
  type MembershipTerm,
} from "@tetraboard/context-payments";
import { paymentConfig } from "./config";
import { readRecordedStripeAccount } from "./stripeAccountBinding";

type MembershipRow = {
  id: string;
  member_until_ms: number | null;
  cancel_at_period_end: number | null;
  first_paid_at_ms: number | null;
};

export class D1MembershipReader implements MembershipReader {
  constructor(private readonly db: D1Database) {}

  async readMembershipTerms(ids: readonly string[]): Promise<Map<string, MembershipTerm[]>> {
    const terms = new Map<string, MembershipTerm[]>();
    for (let offset = 0; offset < ids.length; offset += 100) {
      const chunk = ids.slice(offset, offset + 100);
      const { results } = await this.db
        .prepare(`SELECT u.id, s.member_until_ms, s.cancel_at_period_end, s.first_paid_at_ms
          FROM user u
          LEFT JOIN payment_subscriptions s ON s.account_id=u.id AND s.match_state='matched'
          WHERE u.id IN (${chunk.map(() => "?").join(",")}) AND COALESCE(u.isAnonymous, 0)=0
            AND NOT EXISTS(SELECT 1 FROM deleted_accounts d WHERE d.id=u.id)
          ORDER BY s.member_until_ms DESC, s.first_paid_at_ms ASC, s.subscription_id ASC`)
        .bind(...chunk)
        .all<MembershipRow>();
      for (const row of results) {
        const term = {
          memberUntilMs: row.member_until_ms,
          cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
          firstPaidAtMs: row.first_paid_at_ms,
        };
        const accountTerms = terms.get(row.id);
        if (accountTerms) accountTerms.push(term);
        else terms.set(row.id, [term]);
      }
    }
    return terms;
  }
}

export function readD1SupporterMemberships(
  db: D1Database,
  accountIds: readonly string[],
  nowMs: number,
) {
  return readSupporterMemberships(new D1MembershipReader(db), accountIds, nowMs);
}

export function configuredMembershipMode(env: Env) {
  return env.PAYMENT_ACCOUNT_SETUP_ID ? undefined : paymentConfig(env)?.livemode;
}

export const matchedMembershipSql = (accountId: string, now: string) =>
  `EXISTS(SELECT 1 FROM payment_subscriptions s WHERE s.account_id=${accountId}
    AND s.match_state='matched' AND s.member_until_ms > ${now})`;

export const configuredEntitlementSql = (accountId: string, livemode: string, now: string) =>
  `EXISTS(SELECT 1 FROM payment_stripe_accounts p
    WHERE p.id=1 AND p.livemode=${livemode} AND length(p.account_id)>0)
  AND ${matchedMembershipSql(accountId, now)}`;

export async function readConfiguredSupporterMemberships(
  env: Env,
  accountIds: readonly string[],
  nowMs: number,
) {
  const livemode = configuredMembershipMode(env);
  if (
    !accountIds.length ||
    livemode === undefined ||
    !(await readRecordedStripeAccount(env.APP_DB, livemode))
  )
    return null;
  return readD1SupporterMemberships(env.APP_DB, accountIds, nowMs);
}

export async function readSupporterEntitlements(
  env: Env,
  accountIds: readonly string[],
  nowMs: number,
) {
  const memberships = await readConfiguredSupporterMemberships(env, accountIds, nowMs);
  const entitled = new Set<string>();
  for (const [id, membership] of memberships ?? []) {
    if (membership.active) entitled.add(id);
  }
  return entitled;
}
