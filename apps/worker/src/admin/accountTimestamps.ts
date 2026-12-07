import { accountCreatedAtMsSql } from "@tetraboard/context-account";
import { originalLoginProviderSql } from "../adapters/account/lastLogin";
import { accountNotDeletedSql } from "../db/deletionGuard";

export type AdminAccountTimestamps = {
  createdAtMs: number;
  lastLoginAtMs: number | null;
};

// 管理一覧のクエリは user を u として参照します。
export const adminAccountTimestampColumns = `${accountCreatedAtMsSql("u.createdAt")} AS createdAtMs,
  (SELECT CASE WHEN COUNT(*)=1 THEN MAX(original.last_login_at_ms) END
    FROM account original WHERE original.userId=u.id AND ${originalLoginProviderSql}) AS lastLoginAtMs`;

export const adminAccountVisibleSql = `${accountNotDeletedSql("u.id")}
  AND NOT EXISTS(SELECT 1 FROM guest_account_merges m WHERE m.guest_id=u.id)`;
