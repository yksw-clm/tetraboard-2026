import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { paymentSubscriptions } from "./payments";

export const paymentBadgeRollout = sqliteTable("payment_badge_rollout", {
  id: integer("id").primaryKey().notNull(),
  installedAtMs: integer("installed_at_ms").notNull(),
});

export const paymentBadgeHistory = sqliteTable(
  "payment_badge_history",
  {
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    subscriptionId: text("subscription_id").notNull(),
    accountId: text("account_id").notNull(),
    stripeCustomerId: text("stripe_customer_id").notNull(),
    priceId: text("price_id").notNull(),
    databaseId: text("database_id").notNull(),
    databaseOpenedAtMs: integer("database_opened_at_ms").notNull(),
    generation: integer("generation").notNull(),
    intervalId: text("interval_id"),
    startMs: integer("start_ms"),
    untilMs: integer("until_ms"),
    deniedAtMs: integer("denied_at_ms"),
    graceJson: text("grace_json").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.stripeAccountId, t.livemode, t.subscriptionId] }),
    index("payment_badge_history_account").on(t.accountId),
  ],
);

export const paymentBadgePeriods = sqliteTable(
  "payment_badge_periods",
  {
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => paymentSubscriptions.subscriptionId, { onDelete: "cascade" }),
    generation: integer("generation").notNull(),
    scanId: text("scan_id").notNull(),
    correlator: text("correlator").notNull(),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    initial: integer("initial").notNull(),
  },
  (t) => [
    primaryKey({
      columns: [
        t.stripeAccountId,
        t.livemode,
        t.subscriptionId,
        t.generation,
        t.scanId,
        t.startMs,
        t.endMs,
      ],
    }),
    index("payment_badge_periods_correlator").on(t.correlator),
  ],
);

export const supporterBadgeVisibility = sqliteTable(
  "supporter_badge_visibility",
  {
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    accountId: text("account_id").notNull(),
    intervalId: text("interval_id"),
    revision: text("revision").notNull(),
    consentVersion: text("consent_version"),
    selectedAtMs: integer("selected_at_ms"),
    databaseId: text("database_id").notNull(),
    databaseOpenedAtMs: integer("database_opened_at_ms").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.stripeAccountId, t.livemode, t.accountId] }),
    index("supporter_badge_visibility_account").on(t.accountId),
  ],
);
