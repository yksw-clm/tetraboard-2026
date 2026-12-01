import { oauthStartedAfterOpen } from "./oauthWriteBoundary";
import { oauthDatabaseNow, providerAuthorizationLifetimeMs } from "./providerAuthorizationClock";
import type { AuthEnv } from "./auth";
import { authSecret } from "./authTokens";

export async function providerDeletionHash(env: AuthEnv, provider: string, subject: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(authSecret(env)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const input = encoder.encode(JSON.stringify(["pending-deletion", provider, subject]));
  const signed = await crypto.subtle.sign("HMAC", key, input);
  return Array.from(new Uint8Array(signed), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function providerNotHeldSql(provider: string, hash: string) {
  return `NOT EXISTS(SELECT 1 FROM deletion_provider_holds WHERE provider=${provider} AND subject_hash=${hash})`;
}

export function currentProviderReleasesSql(provider: string, hash: string) {
  return `SELECT 1 FROM deletion_provider_releases
    WHERE provider=${provider} AND subject_hash=${hash}
      AND released_at_ms>${oauthDatabaseNow}-${providerAuthorizationLifetimeMs}`;
}

export function providerAuthorizationOrderSql(provider: string, hash: string, started: string) {
  return `${started} IS NOT NULL
    AND ${started}<=${oauthDatabaseNow}
    AND ${started}+${providerAuthorizationLifetimeMs}>${oauthDatabaseNow}
    AND NOT EXISTS(${currentProviderReleasesSql(provider, hash)} AND released_at_ms>=${started})`;
}

export function providerAuthorizationSql(provider: string, hash: string, started: string) {
  return `${providerAuthorizationOrderSql(provider, hash, started)} AND ${providerNotHeldSql(provider, hash)}`;
}

export function newProviderAuthorizationSql(
  provider: string,
  hash: string,
  started: string,
  databaseId: string | undefined,
) {
  return `${oauthStartedAfterOpen(started, databaseId)} AND ${providerAuthorizationSql(provider, hash, started)}`;
}

export function pruneProviderRelease(db: D1Database, provider: string, hash: string) {
  return db
    .prepare(`DELETE FROM deletion_provider_releases WHERE provider=? AND subject_hash=?
    AND released_at_ms<=${oauthDatabaseNow}-${providerAuthorizationLifetimeMs}`)
    .bind(provider, hash);
}
