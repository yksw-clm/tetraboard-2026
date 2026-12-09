import { oauthDatabaseNow } from "../account/providerAuthorizationClock";
import { deletionWritesAvailable } from "../account/oauthWriteBoundary";
import { minimumRevocationLifetimeMs } from "./revocationTiming";
import { sessionExpiryMsSql } from "../account/sessionExpiry";
import type { DeletionCredential } from "./deletionCredentials";
import {
  deletionDatabaseNow,
  deletionVerificationParams,
  verifiedDeletionSql,
  type DeletionVerification,
} from "./deletionVerification";
import {
  acceptedDeletionSql,
  deletionGuard,
  type DeletionBatch,
  type DeletionScope,
} from "../../db/deletionGuard";
import { oauthCredentialProvidersSql } from "../../db/oauthCredentialProviders";

export type CheckedDeletion = {
  proof: DeletionVerification;
  credentials: DeletionCredential[];
  strict: boolean;
};

const supportedProviders = `providerId IN (${oauthCredentialProvidersSql})`;
const canInsertDeletion = `u.id=?1 AND NOT EXISTS(SELECT 1 FROM account_room_seats s WHERE s.account_id=u.id)
  AND NOT EXISTS(SELECT 1 FROM deleted_accounts d WHERE d.id=u.id)`;

const currentCredentialsMatch = `
  (SELECT COUNT(*) FROM account WHERE userId=?1 AND ${supportedProviders})=?7
  AND NOT EXISTS(
    SELECT 1 FROM account a WHERE userId=?1 AND ${supportedProviders}
      AND NOT EXISTS(SELECT 1 FROM json_each(?8) checked
        WHERE a.id=json_extract(checked.value,'$.id')
          AND a.providerId=json_extract(checked.value,'$.provider')
          AND a.accountId=json_extract(checked.value,'$.subject')
          AND a.addedLoginProvider=json_extract(checked.value,'$.added')
          AND (?9=0 OR (
            a.accessToken IS json_extract(checked.value,'$.token')
            AND a.accessTokenExpiresAt IS json_extract(checked.value,'$.expires')
            AND ${sessionExpiryMsSql("a.accessTokenExpiresAt")}>=${deletionDatabaseNow} + ${minimumRevocationLifetimeMs}
          ))
      ))`;

export function insertDeletionStatement(
  db: D1Database,
  { accountId, batchReceipt }: DeletionBatch,
  now: number,
  databaseId: string | undefined,
  checked?: CheckedDeletion,
) {
  const verification = checked
    ? `${verifiedDeletionSql}
      AND NOT EXISTS(SELECT 1 FROM deletion_provider_authorizations
        WHERE challenge_id=?4 AND session_id=?2 AND expires_at_ms>${deletionDatabaseNow})
      AND ${currentCredentialsMatch}`
    : `NOT EXISTS(SELECT 1 FROM account WHERE userId=?1 AND addedLoginProvider=1 AND ${supportedProviders})`;
  const values = checked
    ? [
        ...deletionVerificationParams(checked.proof, now),
        batchReceipt,
        checked.credentials.length,
        JSON.stringify(checked.credentials),
        Number(checked.strict),
      ]
    : [accountId, null, null, null, now, batchReceipt];
  return db
    .prepare(`INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash,avatar_key)
    SELECT u.id,COALESCE(${oauthDatabaseNow},?5),?6,u.avatarKey FROM user u WHERE ${canInsertDeletion} AND ${verification} AND ${deletionWritesAvailable(databaseId)}
    RETURNING id`)
    .bind(...values);
}

export function consumeSeatedChallenge(db: D1Database, proof: DeletionVerification, now: number) {
  return db
    .prepare(`UPDATE deletion_challenges
    SET verified_at_ms=NULL,verified_session_id=NULL,oauth_state=NULL
    WHERE id=?4 AND ${verifiedDeletionSql}
      AND EXISTS(SELECT 1 FROM account_room_seats WHERE account_id=?1)`)
    .bind(...deletionVerificationParams(proof, now));
}

export function captureProviderRevocations(
  db: D1Database,
  { accountId, batchReceipt }: DeletionBatch,
  requireSuccess: boolean,
) {
  return db
    .prepare(`INSERT INTO deletion_revocations(account_id,provider,token,require_success)
    SELECT userId,providerId,accessToken,?2
    FROM account WHERE userId=?1 AND accessToken IS NOT NULL
      AND ${supportedProviders} AND ${acceptedDeletionSql}`)
    .bind(accountId, Number(requireSuccess), batchReceipt);
}

// 解除自体はプロバイダー別に確定するため、旧アカウントのメールと外部IDを先に取り除きます。
export function retireLinkedCredentials(
  db: D1Database,
  { accountId, batchReceipt }: DeletionBatch,
) {
  return [
    db
      .prepare(`DELETE FROM account WHERE userId=?1 AND ${acceptedDeletionSql}`)
      .bind(accountId, batchReceipt),
    db
      .prepare(`UPDATE user SET email='deleted-'||lower(hex(randomblob(16)))||'@tetraboard.invalid',
      emailVerified=0 WHERE id=?1 AND ${acceptedDeletionSql}`)
      .bind(accountId, batchReceipt),
  ];
}

export function queueDeletionStatements(
  db: D1Database,
  { accountId, batchReceipt }: DeletionBatch,
) {
  return [
    // 旧実装の席・保存待ちも確認するため、索引の現存行と削除済みの番号を対象に含めます。
    db
      .prepare(
        `INSERT OR IGNORE INTO deletion_rooms SELECT ?1,room_id FROM room_index WHERE ${acceptedDeletionSql}`,
      )
      .bind(accountId, batchReceipt),
    db
      .prepare(
        `INSERT OR IGNORE INTO deletion_rooms SELECT ?1,room_id FROM room_index_deleted_revisions
      WHERE ${acceptedDeletionSql}`,
      )
      .bind(accountId, batchReceipt),
    db
      .prepare(
        `INSERT OR IGNORE INTO deletion_rooms SELECT account_id,room_id FROM privacy_room_accounts
      WHERE account_id=?1 AND ${acceptedDeletionSql}`,
      )
      .bind(accountId, batchReceipt),
    db
      .prepare(`DELETE FROM deletion_flows WHERE account_id=?1 AND ${acceptedDeletionSql}`)
      .bind(accountId, batchReceipt),
    db
      .prepare(`DELETE FROM deletion_challenges WHERE account_id=?1 AND ${acceptedDeletionSql}`)
      .bind(accountId, batchReceipt),
    db
      .prepare(`DELETE FROM supporter_avatar_frames WHERE account_id=?1 AND ${acceptedDeletionSql}`)
      .bind(accountId, batchReceipt),
  ];
}

export function queueDeletionImagesStatements(db: D1Database, deletion: DeletionScope) {
  const guard = deletionGuard(deletion);
  return [
    db
      .prepare(
        `INSERT OR IGNORE INTO deletion_images SELECT account_id,avatar_key FROM privacy_room_players
      WHERE account_id=?1 AND avatar_key IS NOT NULL AND ${guard.sql}`,
      )
      .bind(...guard.params()),
    db
      .prepare(
        `INSERT OR IGNORE INTO deletion_images SELECT account_id,key FROM privacy_avatar_uploads
      WHERE account_id=?1 AND ${guard.sql}`,
      )
      .bind(...guard.params()),
  ];
}

export function queueRestoredAvatarStatement(db: D1Database, accountId: string, avatarKey: string) {
  const guard = deletionGuard({ accountId });
  return db
    .prepare(`INSERT OR IGNORE INTO deletion_images SELECT id,avatarKey FROM user
    WHERE id=?1 AND avatarKey=?2 AND ${guard.sql}`)
    .bind(...guard.params(avatarKey));
}

export function saveDeletionReceiptStatement(
  db: D1Database,
  { accountId, batchReceipt }: DeletionBatch,
  receiptHash: string,
) {
  return db
    .prepare("UPDATE deleted_accounts SET receipt_hash=?3 WHERE id=?1 AND receipt_hash=?2")
    .bind(accountId, batchReceipt, receiptHash);
}
