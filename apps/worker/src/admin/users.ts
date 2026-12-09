import { accountCreatedAtMsSql, canShowPublicPlayerProfile } from "@tetraboard/context-account";
import {
  adminUsersPageSize,
  playerProfileReferenceSchema,
  type AdminUser,
  type AdminUsersQuery,
} from "@tetraboard/protocol";
import { accountAvatarUrl, validPublicProfileInput } from "../adapters/account/profilePolicy";
import { oauthCredentialProvidersSql } from "../db/oauthCredentialProviders";
import {
  adminAccountTimestampColumns,
  adminAccountVisibleSql,
  type AdminAccountTimestamps,
} from "./accountTimestamps";

type AdminUserRow = AdminAccountTimestamps & {
  rowId: number;
  id: string;
  name: string;
  username: string | null;
  avatarKey: string | null;
  avatarPresetId: string | null;
  publicProfileId: string | null;
  profileCompleted: number | null;
  isAnonymous: number | null;
};

const linkedProviderLookup = `SELECT 1 FROM account a WHERE a.userId=u.id AND a.providerId IN (${oauthCredentialProvidersSql})`;

function adminUsersPageSql(linked: boolean, continuing: boolean) {
  const createdAtMs = accountCreatedAtMsSql("u.createdAt");
  // 統計収集後も連携資格を候補ごとに照会し、連携表全体の読取りを避けます。
  const provider = linked
    ? `(${linkedProviderLookup} LIMIT 1) IS NOT NULL`
    : `NOT EXISTS(
  ${linkedProviderLookup}
)`;
  const candidates = `SELECT u.rowid AS rowId, ${createdAtMs} AS createdAtMs
    FROM user u
    WHERE COALESCE(u.isAnonymous, 0) = ?1 AND ${provider} AND ${adminAccountVisibleSql}`;
  // 同時刻の rowid 境界と、より古い日時の範囲を別々に検索します。
  const page = continuing
    ? `WITH atBoundary AS (
        ${candidates} AND ${createdAtMs} = ?2 AND u.rowid < ?3
        ORDER BY u.rowid DESC LIMIT ?4
      ), earlier AS (
        ${candidates} AND ${createdAtMs} < ?2
        ORDER BY createdAtMs DESC, rowId DESC
        LIMIT ?4 - (SELECT COUNT(*) FROM atBoundary)
      ), page AS (
        SELECT * FROM atBoundary UNION ALL SELECT * FROM earlier
      )`
    : `WITH page AS (${candidates} ORDER BY createdAtMs DESC, rowId DESC LIMIT ?2)`;
  return `${page}
  SELECT page.rowId, u.id, u.name, u.username, u.avatarKey, u.avatarPresetId,
    u.publicProfileId, u.profileCompleted, u.isAnonymous, ${adminAccountTimestampColumns}
  FROM page JOIN user u ON u.rowid=page.rowId
  ORDER BY page.createdAtMs DESC, page.rowId DESC`;
}

export async function readAdminUsers(
  db: D1Database,
  { status, cursor }: AdminUsersQuery,
  readAvatarFrames?: (accounts: readonly string[]) => Promise<ReadonlySet<string>>,
) {
  const linked = status === "linked";
  const anonymous = linked ? 0 : 1;
  const statement = db.prepare(adminUsersPageSql(linked, cursor !== null));
  const limit = adminUsersPageSize + 1;
  const { results } = await (
    cursor
      ? statement.bind(anonymous, cursor.createdAtMs, cursor.rowId, limit)
      : statement.bind(anonymous, limit)
  ).all<AdminUserRow>();
  const page = results.slice(0, adminUsersPageSize);
  const boundary = results.length > adminUsersPageSize ? page.at(-1) : undefined;
  const frames = await readAvatarFrames?.(page.map(({ id }) => id));
  return {
    users: page.map((row) => ({
      ...toAdminUser(row),
      ...(frames?.has(row.id) ? { avatarFrame: "gold" as const } : {}),
    })),
    nextCursor: boundary ? `${status}:${boundary.createdAtMs}:${boundary.rowId}` : null,
  };
}

function toAdminUser(row: AdminUserRow): AdminUser {
  const profileId = playerProfileReferenceSchema.shape.profileId.safeParse(row.publicProfileId);
  return {
    name: row.name.trim() ? row.name : null,
    username: row.username?.trim() ? row.username : null,
    avatarUrl: accountAvatarUrl(row),
    profileId:
      profileId.success && canShowPublicPlayerProfile(row, validPublicProfileInput)
        ? profileId.data
        : null,
    createdAtMs: row.createdAtMs,
    lastLoginAtMs: row.lastLoginAtMs,
  };
}
