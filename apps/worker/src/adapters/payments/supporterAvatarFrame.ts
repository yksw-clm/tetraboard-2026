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
