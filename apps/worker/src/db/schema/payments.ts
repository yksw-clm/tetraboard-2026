import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const paymentAccounts = sqliteTable("payment_accounts", {
  accountId: text("account_id").primaryKey().notNull(),
  correlator: text("correlator").notNull().unique(),
  stripeCustomerId: text("stripe_customer_id").unique(),
  createdAtMs: integer("created_at_ms").notNull(),
});

export const paymentSubscriptions = sqliteTable(
  "payment_subscriptions",
  {
    subscriptionId: text("subscription_id").primaryKey().notNull(),
    accountId: text("account_id"),
    stripeCustomerId: text("stripe_customer_id"),
    matchState: text("match_state"),
    status: text("status"),
    cancelAtPeriodEnd: integer("cancel_at_period_end", { mode: "boolean" })
      .notNull()
      .default(false),
    currentPeriodEndMs: integer("current_period_end_ms"),
    endedAtMs: integer("ended_at_ms"),
    paidThroughMs: integer("paid_through_ms"),
    firstPaidAtMs: integer("first_paid_at_ms"),
    memberUntilMs: integer("member_until_ms"),
    reconciliationProgress: text("reconciliation_progress"),
    lastError: text("last_error", { enum: ["missing", "auth", "other"] }),
    missingConfirmedAtMs: integer("missing_confirmed_at_ms"),
    missingConfirmedGen: integer("missing_confirmed_gen"),
    missingConfirmedAccountId: text("missing_confirmed_account_id"),
    requestedGen: integer("requested_gen").notNull().default(0),
    reconciledGen: integer("reconciled_gen").notNull().default(0),
    leaseToken: text("lease_token"),
    leaseExpiresAtMs: integer("lease_expires_at_ms"),
    reconciledAtMs: integer("reconciled_at_ms"),
    nextAttemptAtMs: integer("next_attempt_at_ms"),
    attempts: integer("attempts").notNull().default(0),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (t) => [
    index("payment_subscriptions_account_idx").on(t.accountId),
    index("payment_subscriptions_retry_idx")
      .on(t.nextAttemptAtMs, t.updatedAtMs)
      .where(sql`${t.requestedGen} > ${t.reconciledGen}`),
    index("payment_subscriptions_membership_end_idx").on(t.memberUntilMs),
    index("payment_subscriptions_stale_idx")
      .on(t.reconciledAtMs)
      .where(sql`${t.endedAtMs} IS NULL AND ${t.status} NOT IN ('canceled', 'incomplete_expired')`),
  ],
);

export const paymentWebhookEvents = sqliteTable(
  "payment_webhook_events",
  {
    eventId: text("event_id").primaryKey().notNull(),
    eventType: text("event_type").notNull(),
    subscriptionId: text("subscription_id"),
    receivedAtMs: integer("received_at_ms").notNull(),
    processedAtMs: integer("processed_at_ms"),
  },
  (t) => [
    index("payment_webhook_events_subscription_idx").on(t.subscriptionId),
    index("payment_webhook_events_received_idx").on(t.receivedAtMs),
  ],
);

export const paymentReconciliationRuns = sqliteTable("payment_reconciliation_runs", {
  name: text("name").primaryKey().notNull(),
  phase: text("phase", { enum: ["stripe", "known"] })
    .notNull()
    .default("stripe"),
  cursor: text("cursor"),
  startedAtMs: integer("started_at_ms").notNull(),
  updatedAtMs: integer("updated_at_ms").notNull(),
  completedAtMs: integer("completed_at_ms"),
});

export const paymentStripeAccounts = sqliteTable(
  "payment_stripe_accounts",
  {
    id: integer("id").primaryKey().notNull(),
    accountId: text("account_id").notNull(),
    livemode: integer("livemode", { mode: "boolean" }).notNull(),
    recordedAtMs: integer("recorded_at_ms").notNull(),
  },
  (t) => [check("payment_stripe_accounts_singleton", sql`${t.id}=1`)],
);
