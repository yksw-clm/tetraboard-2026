import { accountCreatedAtMsSql } from "@tetraboard/context-account";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { oauthCredentialProvidersSql } from "../oauthCredentialProviders";

export const user = sqliteTable(
  "user",
  {
    id: text("id").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: integer("emailVerified").notNull(),
    image: text("image"),
    createdAt: integer("createdAt").notNull(),
    updatedAt: integer("updatedAt").notNull(),
    isAnonymous: integer("isAnonymous"),
    username: text("username"),
    profileCompleted: integer("profileCompleted"),
    avatarKey: text("avatarKey"),
    isTestUser: integer("isTestUser"),
    guestNameCustomized: integer("guestNameCustomized"),
    publicProfileId: text("publicProfileId"),
    guestRegisteredAt: integer("guestRegisteredAt"),
    avatarPresetId: text("avatarPresetId"),
    profileMessage: text("profileMessage")
      .notNull()
      .default(sql`''`),
    favoriteGames: text("favoriteGames")
      .notNull()
      .default(sql`'[]'`),
    oauthWriteStartedAtMs: integer("oauth_write_started_at_ms"),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    unique("user_email_unique").on(t.email),
    unique("user_username_unique").on(t.username),
    uniqueIndex("user_username_normalized_idx").on(sql`LOWER("username")`),
    uniqueIndex("user_public_profile_id_idx").on(t.publicProfileId),
    index("user_admin_status_created_at_idx").on(
      sql`COALESCE("isAnonymous", 0)`,
      sql.raw(accountCreatedAtMsSql("createdAt")),
    ),
  ],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").notNull(),
    accountId: text("accountId").notNull(),
    providerId: text("providerId").notNull(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("accessToken"),
    refreshToken: text("refreshToken"),
    idToken: text("idToken"),
    accessTokenExpiresAt: integer("accessTokenExpiresAt"),
    refreshTokenExpiresAt: integer("refreshTokenExpiresAt"),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("createdAt").notNull(),
    updatedAt: integer("updatedAt").notNull(),
    addedLoginProvider: integer("addedLoginProvider").notNull().default(0),
    oauthWriteStartedAtMs: integer("oauth_write_started_at_ms"),
    lastLoginAtMs: integer("last_login_at_ms"),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("account_userId_idx").on(t.userId),
    uniqueIndex("account_provider_identity_idx").on(t.providerId, t.accountId),
    uniqueIndex("account_user_login_provider_idx")
      .on(t.userId, t.providerId)
      .where(sql.raw(`"providerId" IN (${oauthCredentialProvidersSql})`)),
    // D1 を先に更新する間、旧 Worker の UPSERT には 0065 と同じ条件の索引が必要です。
    uniqueIndex("account_user_login_provider_legacy_idx")
      .on(t.userId, t.providerId)
      .where(sql`"providerId" = 'google' OR "providerId" = 'discord'`),
  ],
);

export const session = sqliteTable(
  "session",
  {
    id: text("id").notNull(),
    expiresAt: integer("expiresAt").notNull(),
    token: text("token").notNull(),
    createdAt: integer("createdAt").notNull(),
    updatedAt: integer("updatedAt").notNull(),
    ipAddress: text("ipAddress"),
    userAgent: text("userAgent"),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    loginProvider: text("loginProvider"),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    unique("session_token_unique").on(t.token),
    index("session_userId_idx").on(t.userId),
  ],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").notNull(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expiresAt").notNull(),
    createdAt: integer("createdAt").notNull(),
    updatedAt: integer("updatedAt").notNull(),
  },
  (t) => [primaryKey({ columns: [t.id] }), index("verification_identifier_idx").on(t.identifier)],
);

export const rateLimit = sqliteTable(
  "rateLimit",
  {
    id: text("id").notNull(),
    key: text("key").notNull(),
    count: integer("count").notNull(),
    lastRequest: integer("lastRequest").notNull(),
  },
  (t) => [primaryKey({ columns: [t.id] }), unique("rateLimit_key_unique").on(t.key)],
);

export const avatarDeletions = sqliteTable(
  "avatar_deletions",
  {
    key: text("key").notNull(),
  },
  (t) => [primaryKey({ columns: [t.key] })],
);

export const loginProviderLinks = sqliteTable(
  "login_provider_links",
  {
    id: text("id").primaryKey().notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    sourceId: text("source_id").notNull(),
    sourceProvider: text("source_provider").notNull(),
    sourceSubject: text("source_subject").notNull(),
    targetProvider: text("target_provider").notNull(),
    stage: text("stage").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
    bindingHash: text("binding_hash").notNull(),
    stateHash: text("state_hash"),
    codeVerifier: text("code_verifier"),
    nonce: text("nonce"),
    startedAtMs: integer("started_at_ms"),
  },
  (t) => [
    uniqueIndex("login_provider_links_state_idx").on(t.stateHash),
    index("login_provider_links_session_idx").on(t.sessionId),
    index("login_provider_links_user_idx").on(t.userId),
    index("login_provider_links_expiry_idx").on(t.expiresAtMs),
  ],
);

export const oauthWriteBoundary = sqliteTable("oauth_write_boundary", {
  id: integer("id").primaryKey(),
  phase: text("phase").notNull(),
  challenge: text("challenge").notNull(),
  closedAtMs: integer("closed_at_ms").notNull(),
  openedAtMs: integer("opened_at_ms"),
  databaseId: text("database_id"),
  legacyChangedAtMs: integer("legacy_changed_at_ms"),
  sealedAtMs: integer("sealed_at_ms"),
});
