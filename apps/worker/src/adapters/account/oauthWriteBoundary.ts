import { oauthDatabaseNow } from "./providerAuthorizationClock";

export const databaseIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function databaseIdSql(id: string | undefined) {
  return id && databaseIdPattern.test(id) ? `'${id}'` : "NULL";
}

export function newOAuthWritesOpen(databaseId: string | undefined) {
  return `EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1
    AND phase='open' AND database_id=${databaseIdSql(databaseId)}
    AND opened_at_ms BETWEEN 0 AND ${oauthDatabaseNow})`;
}

export function restoredDatabaseWritesOpen(databaseId: string | undefined) {
  return `EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='restoring'
    AND database_id=${databaseIdSql(databaseId)} AND sealed_at_ms IS NULL)`;
}

export function oauthStartedAfterOpen(startedAt: string, databaseId: string | undefined) {
  return `${newOAuthWritesOpen(databaseId)} AND ${startedAt}>
    (SELECT opened_at_ms FROM oauth_write_boundary WHERE id=1)`;
}

// 準備中は退会を処理します。復元中と、別のDBからコピーした開放状態では新しい作業を始めません。
export function deletionWritesAvailable(databaseId: string | undefined) {
  return `EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND
    (phase='preparing' OR (phase='open' AND database_id=${databaseIdSql(databaseId)}
      AND opened_at_ms BETWEEN 0 AND ${oauthDatabaseNow})))`;
}

export function existingOAuthWritesAvailable(databaseId: string | undefined, startedAt: string) {
  return `${deletionWritesAvailable(databaseId)} AND EXISTS(SELECT 1 FROM oauth_write_boundary
    WHERE id=1 AND (phase='preparing' OR ${startedAt}>opened_at_ms))`;
}
