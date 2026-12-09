import type { LoginProvider } from "@tetraboard/context-account";
import { accountNotDeletedSql } from "../../db/deletionGuard";
import { oauthCredentialProvidersSql } from "../../db/oauthCredentialProviders";
import type { AuthEnv } from "./auth";
import { deletionWritesAvailable } from "./oauthWriteBoundary";
import { oauthDatabaseNow } from "./providerAuthorizationClock";
import { sessionExpiryMsSql } from "./sessionExpiry";

export type IssuedOAuthSession = {
  id: string;
  token: string;
  provider: LoginProvider;
  issuedAtMs: number;
};

export const originalLoginProviderSql = `original.providerId IN (${oauthCredentialProvidersSql}) AND original.addedLoginProvider=0`;

export async function recordLastLogin(env: AuthEnv, session: IssuedOAuthSession) {
  const { id, token, provider, issuedAtMs } = session;
  if (!Number.isSafeInteger(issuedAtMs) || issuedAtMs < 0) return;
  // 昇格でセッションの所有者が移るため、更新と同じSQLで現在の所有者を特定します。
  await env.APP_DB.prepare(`UPDATE account SET last_login_at_ms=?4
    WHERE id=(
      SELECT CASE WHEN COUNT(*)=1 THEN MIN(original.id) END
      FROM session s JOIN user u ON u.id=s.userId JOIN account original ON original.userId=u.id
      WHERE s.id=?1 AND s.token=?2 AND s.loginProvider=?3
      AND (${sessionExpiryMsSql("s.expiresAt")})>${oauthDatabaseNow}
      AND ${originalLoginProviderSql}
      AND COALESCE(u.isAnonymous,0)=0
      AND EXISTS(SELECT 1 FROM account authenticated WHERE authenticated.userId=u.id AND authenticated.providerId=?3)
      AND ${accountNotDeletedSql("u.id")}
      AND NOT EXISTS(SELECT 1 FROM guest_account_merges m WHERE m.guest_id=u.id)
    )
    AND ${deletionWritesAvailable(env.OAUTH_WRITE_DB_ID)}
    AND (last_login_at_ms IS NULL OR last_login_at_ms<?4)`)
    .bind(id, token, provider, issuedAtMs)
    .run();
}
