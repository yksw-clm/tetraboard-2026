import {
  oauthDatabaseNow as dbNow,
  providerAuthorizationLifetimeMs as lifetime,
} from "../../apps/worker/src/adapters/account/providerAuthorizationClock";

const activeClaims = `EXISTS(SELECT 1 FROM deletion_revocations WHERE revocation_claim_until_ms>${dbNow})
  OR EXISTS(SELECT 1 FROM deleted_accounts WHERE revocation_claim_until_ms>${dbNow})`;

const pending = `SELECT account_id,provider FROM deletion_revocations
  UNION ALL SELECT id,provider FROM deleted_accounts WHERE revocation_token IS NOT NULL`;

const unidentified = `EXISTS(SELECT 1 FROM (${pending}) p WHERE
  p.provider IS NULL OR p.provider NOT IN ('google','discord') OR
  (NOT EXISTS(SELECT 1 FROM deletion_provider_holds h WHERE h.account_id=p.account_id AND h.provider=p.provider)
    AND NOT EXISTS(SELECT 1 FROM account a WHERE a.userId=p.account_id AND a.providerId=p.provider AND a.accountId<>'')))`;

const unprotectedAttempts = `EXISTS(SELECT 1 FROM deletion_revocation_attempts a WHERE NOT EXISTS(
  SELECT 1 FROM deletion_provider_holds h WHERE h.account_id=a.account_id AND h.provider=a.provider))`;

const settled = `NOT (${activeClaims}) AND NOT (${unidentified}) AND NOT (${unprotectedAttempts})
  AND NOT EXISTS(SELECT 1 FROM deletion_provider_releases WHERE released_at_ms>${dbNow})`;

export const boundaryStatusSql = `SELECT phase,challenge,database_id,closed_at_ms,opened_at_ms,
  ${dbNow} AS now_ms FROM oauth_write_boundary WHERE id=1`;

export const freezeBoundarySql = `UPDATE oauth_write_boundary
  SET phase='restoring',challenge=?1,closed_at_ms=${dbNow},opened_at_ms=NULL
  WHERE id=1 AND phase='open' AND challenge=?2 AND database_id=?3 RETURNING 1 AS changed`;

export const stageBoundarySql = `UPDATE oauth_write_boundary
  SET phase='restoring',challenge=?1,closed_at_ms=${dbNow},opened_at_ms=NULL,database_id=?2
  WHERE id=1 AND challenge<>?1 RETURNING 1 AS changed`;

export const safeBackupSql = `SELECT ${dbNow} AS captured_at_ms FROM oauth_write_boundary
  WHERE id=1 AND phase='restoring' AND challenge=?1 AND database_id=?2
    AND CAST(?3 AS INTEGER) BETWEEN closed_at_ms AND ${dbNow} AND ${settled}`;

export const backupQueries = {
  legacy: `SELECT id,provider,revocation_token FROM deleted_accounts WHERE revocation_token IS NOT NULL
    ORDER BY id LIMIT 50 OFFSET ?1`,
  revocations: `SELECT account_id,provider,token,require_success,revocation_confirmed FROM deletion_revocations
    ORDER BY account_id,provider LIMIT 50 OFFSET ?1`,
  attempts: `SELECT account_id,provider,claim_id FROM deletion_revocation_attempts ORDER BY claim_id LIMIT 50 OFFSET ?1`,
  holds: `SELECT account_id,provider,subject_hash FROM deletion_provider_holds ORDER BY provider,subject_hash LIMIT 50 OFFSET ?1`,
} as const;

export const backupReleasesSql = `SELECT provider,subject_hash,released_at_ms FROM deletion_provider_releases
  WHERE released_at_ms>?1-${lifetime} AND released_at_ms<=CAST(?1 AS INTEGER)
    AND (provider,subject_hash)>(?2,?3)
  ORDER BY provider,subject_hash LIMIT 50`;

export const mergeReleasesSql = `INSERT INTO deletion_provider_releases(provider,subject_hash,released_at_ms)
  SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]')
  FROM json_each(?2)
  WHERE json_extract(value,'$[2]')>${dbNow}-${lifetime}
    AND EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='restoring' AND challenge=?1)
  ON CONFLICT(provider,subject_hash) DO UPDATE SET released_at_ms=MAX(released_at_ms,excluded.released_at_ms)`;

export const verifyReleasesSql = `SELECT COUNT(*) AS missing FROM json_each(?1) e
  WHERE json_extract(e.value,'$[2]')>${dbNow}-${lifetime}
    AND NOT EXISTS(SELECT 1 FROM deletion_provider_releases r
      WHERE r.provider=json_extract(e.value,'$[0]') AND r.subject_hash=json_extract(e.value,'$[1]')
        AND r.released_at_ms>=json_extract(e.value,'$[2]'))`;

export const openBoundarySql = `UPDATE oauth_write_boundary
  SET phase='open',opened_at_ms=${dbNow},database_id=?4
  WHERE id=1 AND phase=?1 AND challenge=?2
    AND CAST(?3 AS INTEGER) BETWEEN closed_at_ms AND ${dbNow}
    AND ${settled}
    AND ((phase='preparing' AND database_id IS NULL AND CAST(?3 AS INTEGER)<=${dbNow}-${lifetime}
        AND COALESCE(legacy_changed_at_ms,0)<=${dbNow}-${lifetime}
        AND NOT EXISTS(SELECT 1 FROM deleted_accounts WHERE revocation_token IS NOT NULL)
        AND NOT EXISTS(SELECT 1 FROM deletion_revocation_attempts))
      OR (phase='restoring' AND database_id=?4 AND CAST(?5 AS INTEGER)=1))
  RETURNING 1 AS changed`;
