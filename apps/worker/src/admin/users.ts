import { accountCreatedAtMsSql, canShowPublicPlayerProfile } from "@tetraboard/context-account";
import {
  adminUsersPageSize,
  playerProfileReferenceSchema,
  type AdminUser,
  type AdminUsersQuery,
} from "@tetraboard/protocol";
import { accountAvatarUrl, validPublicProfileInput } from "../adapters/account/profilePolicy";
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

const hasLinkedProvider = `EXISTS(
  SELECT 1 FROM account a WHERE a.userId=u.id AND a.providerId IN ('google','discord')
)`;

export async function readAdminUsers(db: D1Database, { status, cursor }: AdminUsersQuery) {
  const tab =
    status === "linked"
      ? `COALESCE(u.isAnonymous,0)=0 AND ${hasLinkedProvider}`
      : `u.isAnonymous=1 AND NOT ${hasLinkedProvider}`;
  const createdAtMs = accountCreatedAtMsSql("u.createdAt");
  const statement = db.prepare(`WITH page AS (
    SELECT u.rowid AS rowId, ${createdAtMs} AS createdAtMs
    FROM user u WHERE ${tab} AND ${adminAccountVisibleSql}
    ${cursor ? `AND (${createdAtMs}, u.rowid) < (?, ?)` : ""}
    ORDER BY createdAtMs DESC, rowId DESC LIMIT ?
  )
  SELECT page.rowId, u.id, u.name, u.username, u.avatarKey, u.avatarPresetId,
    u.publicProfileId, u.profileCompleted, u.isAnonymous, ${adminAccountTimestampColumns}
  FROM page JOIN user u ON u.rowid=page.rowId
  ORDER BY page.createdAtMs DESC, page.rowId DESC`);
  const limit = adminUsersPageSize + 1;
  const { results } = await (
    cursor ? statement.bind(cursor.createdAtMs, cursor.rowId, limit) : statement.bind(limit)
  ).all<AdminUserRow>();
  const page = results.slice(0, adminUsersPageSize);
  const boundary = results.length > adminUsersPageSize ? page.at(-1) : undefined;
  return {
    users: page.map(toAdminUser),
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
