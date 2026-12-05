import { configuredMembershipMode } from "./paymentMemberships";
import { accountNotDeletedSql } from "../../db/deletionGuard";
import { databaseNow, paymentWritesOpen, supporterSessionSql } from "./supporterAccess";
import type { SupporterIdentity } from "./supporterAccess";

export async function readSupporterAvatarFrame(db: D1Database, accountId: string) {
  const enabled = await db
    .prepare(`SELECT COALESCE(
      (SELECT enabled FROM supporter_avatar_frames WHERE account_id=?1), 1
    ) AS enabled WHERE ${accountNotDeletedSql("?1")}`)
    .bind(accountId)
    .first<number>("enabled");
  return enabled === 1;
}

export async function readPublicAvatarFrames(env: Env, accountIds: Iterable<string>) {
  const ids = [...new Set(accountIds)];
  const livemode = configuredMembershipMode(env);
  if (!ids.length || livemode === undefined) return new Set<string>();
  const now = Date.now();
  const pages = [];
  for (let offset = 0; offset < ids.length; offset += 98) {
    const page = ids.slice(offset, offset + 98);
    pages.push(
      env.APP_DB.prepare(
        `SELECT u.id FROM user u
        LEFT JOIN supporter_avatar_frames f ON f.account_id = u.id
        WHERE u.id IN (${page.map(() => "?").join(",")})
          AND COALESCE(u.isAnonymous, 0) = 0 AND ${accountNotDeletedSql("u.id")}
          AND COALESCE(f.enabled, 1) = 1
          AND EXISTS (SELECT 1 FROM payment_stripe_accounts p
            WHERE p.id = 1 AND p.livemode = ? AND length(p.account_id) > 0)
          AND EXISTS (SELECT 1 FROM payment_subscriptions s
            WHERE s.account_id = u.id AND s.match_state = 'matched' AND s.member_until_ms > ?)`,
      ).bind(...page, Number(livemode), now),
    );
  }
  const results = await env.APP_DB.batch<{ id: string }>(pages);
  return new Set(results.flatMap((page) => page.results.map(({ id }) => id)));
}

export async function tryPublicAvatarFrames(env: Env, accountIds: Iterable<string>) {
  try {
    return await readPublicAvatarFrames(env, accountIds);
  } catch {
    console.error("Supporter avatar frames unavailable");
    return new Set<string>();
  }
}

export async function saveSupporterAvatarFrame(
  env: Env,
  { accountId, sessionId }: SupporterIdentity,
  enabled: boolean,
) {
  const result = await env.APP_DB.prepare(
    `INSERT INTO supporter_avatar_frames (account_id,enabled,updated_at_ms)
    SELECT ?1,?3,${databaseNow}
    WHERE ${supporterSessionSql("?1", "?2")} AND ${paymentWritesOpen(env)}
    AND EXISTS(SELECT 1 FROM payment_subscriptions WHERE account_id=?1
      AND match_state='matched' AND member_until_ms > ${databaseNow})
    ON CONFLICT(account_id) DO UPDATE
    SET enabled=excluded.enabled, updated_at_ms=excluded.updated_at_ms`,
  )
    .bind(accountId, sessionId, Number(enabled))
    .run();
  return result.meta.changes > 0;
}
