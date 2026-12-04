import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const paymentDeletionHandoff = sqliteTable(
  "payment_deletion_handoff",
  {
    accountId: text("account_id").primaryKey().notNull(),
    requestedAtMs: integer("requested_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
    requestedGen: integer("requested_gen").notNull().default(1),
    completedGen: integer("completed_gen").notNull().default(0),
    nextAttemptAtMs: integer("next_attempt_at_ms").notNull().default(0),
    leaseToken: text("lease_token"),
    leaseUntilMs: integer("lease_until_ms").notNull().default(0),
  },
  (t) => [index("payment_withdrawal_due").on(t.nextAttemptAtMs, t.accountId)],
);

export const paymentWithdrawalWork = sqliteTable(
  "payment_withdrawal_work",
  {
    accountId: text("account_id").notNull(),
    requestedAtMs: integer("requested_at_ms").notNull(),
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    kind: text("kind").notNull(),
    targetId: text("target_id").notNull(),
    parentId: text("parent_id"),
    scheduledGen: integer("scheduled_gen").notNull().default(0),
    pending: integer("pending").notNull().default(1),
    issue: text("issue"),
    cursor: text("cursor"),
    evidence: text("evidence"),
    nextAttemptAtMs: integer("next_attempt_at_ms").notNull().default(0),
    chargeId: text("charge_id"),
  },
  (t) => [
    primaryKey({
      columns: [t.accountId, t.requestedAtMs, t.stripeAccountId, t.livemode, t.kind, t.targetId],
    }),
    index("payment_withdrawal_work_charge")
      .on(t.stripeAccountId, t.livemode, t.chargeId)
      .where(sql`${t.chargeId} IS NOT NULL`),
    index("payment_withdrawal_work_due").on(t.accountId, t.requestedAtMs, t.nextAttemptAtMs),
  ],
);

export const paymentWithdrawalRefunds = sqliteTable(
  "payment_withdrawal_refunds",
  {
    id: text("id").primaryKey().notNull(),
    accountId: text("account_id").notNull(),
    requestedAtMs: integer("requested_at_ms").notNull(),
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    paymentId: text("payment_id").notNull(),
    chargeId: text("charge_id").notNull(),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    allowedAtMs: integer("allowed_at_ms").notNull(),
    refundId: text("refund_id"),
    status: text("status").notNull(),
  },
  (t) => [
    index("payment_withdrawal_refund_charge").on(t.stripeAccountId, t.livemode, t.chargeId),
    uniqueIndex("payment_withdrawal_refund_in_flight")
      .on(t.stripeAccountId, t.livemode, t.chargeId)
      .where(sql`${t.status} IN ('unknown','pending','requires_action')`),
  ],
);

export const paymentWithdrawalReviews = sqliteTable(
  "payment_withdrawal_reviews",
  {
    accountId: text("account_id").notNull(),
    requestedAtMs: integer("requested_at_ms").notNull(),
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    paymentId: text("payment_id").notNull(),
    chargeId: text("charge_id").notNull(),
    paidAtMs: integer("paid_at_ms").notNull(),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    generation: integer("generation").notNull(),
    decision: text("decision").notNull(),
    evidenceRef: text("evidence_ref").notNull(),
    reviewerId: text("reviewer_id").notNull(),
    reviewedAtMs: integer("reviewed_at_ms").notNull(),
    captureNotBeforeMs: integer("capture_not_before_ms"),
  },
  (t) => [
    primaryKey({
      columns: [
        t.accountId,
        t.requestedAtMs,
        t.stripeAccountId,
        t.livemode,
        t.paymentId,
        t.generation,
      ],
    }),
  ],
);

export const paymentWithdrawalItemDeletions = sqliteTable(
  "payment_withdrawal_item_deletions",
  {
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    invoiceItemId: text("invoice_item_id").notNull(),
    customerId: text("customer_id").notNull(),
    invoiceId: text("invoice_id"),
    eventId: text("event_id").notNull(),
    observedAtMs: integer("observed_at_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.stripeAccountId, t.livemode, t.invoiceItemId, t.eventId] })],
);
