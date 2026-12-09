import type { AuthEnv } from "../account/auth";
import { providerDeletionHash } from "../account/providerDeletionHold";
import { oauthDatabaseNow } from "../account/providerAuthorizationClock";
import { acceptedDeletionSql, type DeletionBatch } from "../../db/deletionGuard";
import { oauthCredentialProvidersSql } from "../../db/oauthCredentialProviders";

export type ProviderSubject = { provider: string; subject: string };

const rememberRelease = `ON CONFLICT(provider,subject_hash) DO UPDATE
  SET released_at_ms=MAX(released_at_ms,excluded.released_at_ms)`;

export function readDeletionSubjects(db: D1Database, accountId: string) {
  return db
    .prepare(`SELECT providerId AS provider,accountId AS subject FROM account
    WHERE userId=? AND providerId IN (${oauthCredentialProvidersSql})`)
    .bind(accountId)
    .all<ProviderSubject>();
}

export async function captureProviderHolds(
  env: AuthEnv,
  { accountId, batchReceipt }: DeletionBatch,
  credentials: ProviderSubject[],
) {
  return (
    await Promise.all(
      credentials.map(async ({ provider, subject }) => {
        const hash = await providerDeletionHash(env, provider, subject);
        const known = `EXISTS(SELECT 1 FROM account WHERE userId=?1 AND providerId=?2 AND accountId=?4)
      AND ${acceptedDeletionSql}`;
        const revocation =
          "EXISTS(SELECT 1 FROM deletion_revocations WHERE account_id=?1 AND provider=?2)";
        return [
          env.APP_DB.prepare(`INSERT INTO deletion_provider_holds(account_id,provider,subject_hash)
        SELECT ?1,?2,?3 WHERE ${known} AND ${revocation}`).bind(
            accountId,
            provider,
            hash,
            subject,
            batchReceipt,
          ),
          env.APP_DB.prepare(`INSERT INTO deletion_provider_releases(provider,subject_hash,released_at_ms)
        SELECT ?2,?3,${oauthDatabaseNow} WHERE ${known} AND NOT ${revocation} ${rememberRelease}`).bind(
            accountId,
            provider,
            hash,
            subject,
            batchReceipt,
          ),
        ];
      }),
    )
  ).flat();
}

export async function restoreProviderHolds(env: AuthEnv, accountId: string) {
  const { results } =
    await env.APP_DB.prepare(`SELECT a.providerId AS provider,a.accountId AS subject
    FROM account a JOIN deleted_accounts d ON d.id=a.userId
    WHERE d.id=?1 AND d.completed_at_ms IS NULL AND a.providerId IN (${oauthCredentialProvidersSql}) AND a.accountId<>''
      AND (EXISTS(SELECT 1 FROM deletion_revocations r WHERE r.account_id=d.id AND r.provider=a.providerId)
        OR (d.provider=a.providerId AND d.revocation_token IS NOT NULL))
      AND NOT EXISTS(SELECT 1 FROM deletion_provider_holds h WHERE h.account_id=d.id AND h.provider=a.providerId)`)
      .bind(accountId)
      .all<ProviderSubject>();
  if (!results.length) return;
  const statements = await Promise.all(
    results.map(async ({ provider, subject }) => {
      const hash = await providerDeletionHash(env, provider, subject);
      return env.APP_DB.prepare(`INSERT INTO deletion_provider_holds(account_id,provider,subject_hash)
      SELECT a.userId,a.providerId,?4 FROM account a JOIN deleted_accounts d ON d.id=a.userId
      WHERE d.id=?1 AND a.providerId=?2 AND a.accountId=?3 AND d.completed_at_ms IS NULL
        AND (EXISTS(SELECT 1 FROM deletion_revocations r WHERE r.account_id=d.id AND r.provider=a.providerId)
          OR (d.provider=a.providerId AND d.revocation_token IS NOT NULL))
      ON CONFLICT(provider,subject_hash) DO NOTHING`).bind(accountId, provider, subject, hash);
    }),
  );
  await env.APP_DB.batch(statements);
}

export function releaseProviderHoldStatements(
  db: D1Database,
  accountId: string,
  provider: string | null,
) {
  return [
    db
      .prepare(`INSERT INTO deletion_provider_releases(provider,subject_hash,released_at_ms)
      SELECT provider,subject_hash,${oauthDatabaseNow} FROM deletion_provider_holds
      WHERE account_id=?1 AND provider=?2 AND changes()=1 ${rememberRelease}`)
      .bind(accountId, provider),
    db
      .prepare(
        "DELETE FROM deletion_provider_holds WHERE account_id=?1 AND provider=?2 AND changes()=1",
      )
      .bind(accountId, provider),
  ];
}
