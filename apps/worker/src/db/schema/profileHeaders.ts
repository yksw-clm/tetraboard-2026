import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const profileHeaders = sqliteTable("profile_headers", {
  accountId: text("account_id").primaryKey().notNull(),
  version: text("version").notNull(),
});

export const profileHeaderOperations = sqliteTable(
  "profile_header_operations",
  {
    accountId: text("account_id").notNull(),
    operationId: text("operation_id").notNull(),
    viewerRef: text("viewer_ref").notNull(),
    version: text("version").notNull(),
    expectedVersion: text("expected_version"),
    contentHash: text("content_hash"),
    objectKey: text("object_key"),
    publicGeneration: text("public_generation"),
    state: text("state", { enum: ["pending", "current", "retired"] }).notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
    writesInFlight: integer("writes_in_flight").notNull().default(0),
    writeLeaseUntilMs: integer("write_lease_until_ms").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.operationId] }),
    uniqueIndex("profile_header_operation_version").on(t.version),
    uniqueIndex("profile_header_object_key").on(t.objectKey),
    index("profile_header_cleanup").on(t.state, t.expiresAtMs, t.version),
  ],
);

export const profileHeaderSweep = sqliteTable("profile_header_sweep", {
  id: integer("id").primaryKey().notNull(),
  afterKey: text("after_key"),
});
