import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { user } from "./auth";

export const deletedAccounts = sqliteTable(
  "deleted_accounts",
  {
    id: text("id"),
    requestedAtMs: integer("requested_at_ms").notNull(),
    completedAtMs: integer("completed_at_ms"),
    receiptHash: text("receipt_hash").notNull(),
    avatarKey: text("avatar_key"),
    provider: text("provider"),
    revocationToken: text("revocation_token"),
    lastAttemptedAtMs: integer("last_attempted_at_ms")
      .notNull()
      .default(sql`0`),
    revocationClaimId: text("revocation_claim_id"),
    revocationClaimUntilMs: integer("revocation_claim_until_ms"),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    unique("deleted_accounts_receipt_hash_unique").on(t.receiptHash),
  ],
);

export const deletionChallenges = sqliteTable(
  "deletion_challenges",
  {
    id: text("id"),
    accountId: text("account_id").notNull(),
    provider: text("provider").notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
    verifiedAtMs: integer("verified_at_ms"),
    oauthState: text("oauth_state"),
    verifiedSessionId: text("verified_session_id"),
  },
  (t) => [primaryKey({ columns: [t.id] })],
);

export const deletionFlows = sqliteTable(
  "deletion_flows",
  {
    id: text("id"),
    accountId: text("account_id").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.id] })],
);

export const deletionImages = sqliteTable(
  "deletion_images",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => deletedAccounts.id),
    key: text("key").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.key] })],
);

export const deletionRooms = sqliteTable(
  "deletion_rooms",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => deletedAccounts.id),
    roomId: text("room_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.roomId] }),
    index("deletion_rooms_by_room").on(t.roomId, t.accountId),
  ],
);

export const legalConsents = sqliteTable(
  "legal_consents",
  {
    accountId: text("account_id").references(() => user.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    acceptedAtMs: integer("accepted_at_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId] })],
);

export const oauthLegalConsents = sqliteTable(
  "oauth_legal_consents",
  {
    state: text("state"),
    provider: text("provider").notNull(),
    version: text("version").notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.state] })],
);

export const privacyAvatarUploads = sqliteTable(
  "privacy_avatar_uploads",
  {
    key: text("key"),
    accountId: text("account_id").notNull(),
    startedAtMs: integer("started_at_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.key] })],
);

export const privacyRoomAccounts = sqliteTable(
  "privacy_room_accounts",
  {
    accountId: text("account_id").notNull(),
    roomId: text("room_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.roomId] })],
);

export const privacyRoomPlayers = sqliteTable(
  "privacy_room_players",
  {
    accountId: text("account_id").notNull(),
    roomId: text("room_id").notNull(),
    instanceId: text("instance_id").notNull(),
    playerId: text("player_id").notNull(),
    avatarKey: text("avatar_key"),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.roomId, t.instanceId, t.playerId] }),
    index("privacy_room_players_by_room_player").on(t.roomId, t.instanceId, t.playerId),
  ],
);

export const deletionRevocations = sqliteTable(
  "deletion_revocations",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => deletedAccounts.id),
    provider: text("provider").notNull(),
    token: text("token").notNull(),
    requireSuccess: integer("require_success").notNull().default(0),
    revocationConfirmed: integer("revocation_confirmed").notNull().default(0),
    revocationClaimId: text("revocation_claim_id"),
    revocationClaimUntilMs: integer("revocation_claim_until_ms"),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.provider] })],
);

export const deletionProviderAuthorizations = sqliteTable(
  "deletion_provider_authorizations",
  {
    id: text("id").primaryKey().notNull(),
    challengeId: text("challenge_id")
      .notNull()
      .references(() => deletionChallenges.id, { onDelete: "cascade" }),
    flowId: text("flow_id")
      .notNull()
      .references(() => deletionFlows.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    credentialId: text("credential_id").notNull(),
    provider: text("provider").notNull(),
    subject: text("subject").notNull(),
    stateHash: text("state_hash"),
    codeVerifier: text("code_verifier"),
    nonce: text("nonce"),
    expiresAtMs: integer("expires_at_ms").notNull(),
  },
  (t) => [
    uniqueIndex("deletion_provider_authorization_challenge").on(t.challengeId),
    uniqueIndex("deletion_provider_authorization_state").on(t.stateHash),
    index("deletion_provider_authorization_flow").on(t.flowId),
    index("deletion_provider_authorization_expiry").on(t.expiresAtMs),
  ],
);

export const deletionProviderHolds = sqliteTable(
  "deletion_provider_holds",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => deletedAccounts.id),
    provider: text("provider").notNull(),
    subjectHash: text("subject_hash").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.subjectHash] }),
    index("deletion_provider_holds_account").on(t.accountId),
  ],
);

export const deletionRevocationAttempts = sqliteTable(
  "deletion_revocation_attempts",
  {
    claimId: text("claim_id").primaryKey().notNull(),
    accountId: text("account_id").notNull(),
    provider: text("provider").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.accountId, t.provider],
      foreignColumns: [deletionRevocations.accountId, deletionRevocations.provider],
    }),
    index("deletion_revocation_attempts_credential").on(t.accountId, t.provider),
  ],
);

export const deletionProviderReleases = sqliteTable(
  "deletion_provider_releases",
  {
    provider: text("provider").notNull(),
    subjectHash: text("subject_hash").notNull(),
    releasedAtMs: integer("released_at_ms").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.subjectHash] }),
    index("deletion_provider_releases_time_idx").on(t.releasedAtMs),
  ],
);

// 互換経路の処理は既存どおりに進め、結果不明の送信だけを復元時の固定条件に使います。
export const deletionCompatibilityAttempts = sqliteTable("deletion_compatibility_attempts", {
  claimId: text("claim_id").primaryKey().notNull(),
});
