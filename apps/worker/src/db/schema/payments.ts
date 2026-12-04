import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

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
    reconciledPriceId: text("reconciled_price_id"),
    checkoutConsent: text("checkout_consent", {
      enum: ["legacy", "accepted", "pending", "unverified"],
    }),
    managementConflictAtMs: integer("management_conflict_at_ms"),
    checkoutRetry: integer("checkout_retry").notNull().default(0),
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
    checkoutSessionId: text("checkout_session_id"),
  },
  (t) => [
    index("payment_webhook_events_subscription_idx").on(t.subscriptionId),
    index("payment_webhook_events_received_idx").on(t.receivedAtMs),
    index("payment_webhook_events_checkout_idx").on(t.checkoutSessionId),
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

export const paymentCheckoutAttempts = sqliteTable(
  "payment_checkout_attempts",
  {
    id: text("id").primaryKey().notNull(),
    accountId: text("account_id").notNull(),
    correlator: text("correlator").notNull(),
    confirmationHash: text("confirmation_hash").notNull().unique(),
    offerVersion: text("offer_version").notNull(),
    transferVersion: text("transfer_version"),
    acceptedAtMs: integer("accepted_at_ms").notNull(),
    origin: text("origin").notNull(),
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    priceId: text("price_id").notNull(),
    customerId: text("customer_id"),
    paramsJson: text("params_json").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
    sendBeforeMs: integer("send_before_ms").notNull(),
    firstSentAtMs: integer("first_sent_at_ms"),
    holdsSlot: integer("holds_slot").notNull().default(1),
    state: text("state").notNull().default("reserved"),
    scanAfter: text("scan_after"),
    scanUntil: integer("scan_until"),
    nextAttemptAtMs: integer("next_attempt_at_ms").notNull().default(0),
    lease: text("lease"),
    leaseUntilMs: integer("lease_until_ms").notNull().default(0),
  },
  (t) => [
    uniqueIndex("payment_checkout_account_slot")
      .on(t.accountId)
      .where(sql`${t.holdsSlot}=1`),
    index("payment_checkout_by_account").on(t.accountId, t.id),
    index("payment_checkout_by_correlator").on(t.correlator),
    index("payment_checkout_due")
      .on(t.nextAttemptAtMs)
      .where(sql`${t.holdsSlot}=1`),
  ],
);

export const paymentCheckoutConfirmations = sqliteTable(
  "payment_checkout_confirmations",
  {
    tokenHash: text("token_hash").primaryKey().notNull(),
    accountId: text("account_id").notNull(),
    sessionId: text("session_id").notNull(),
    offerVersion: text("offer_version").notNull(),
    attemptId: text("attempt_id"),
    expiresAtMs: integer("expires_at_ms").notNull(),
  },
  (t) => [index("payment_checkout_confirmation_expiry").on(t.expiresAtMs)],
);

export const paymentCheckoutSessions = sqliteTable(
  "payment_checkout_sessions",
  {
    sessionId: text("session_id").primaryKey().notNull(),
    attemptId: text("attempt_id"),
    accountId: text("account_id"),
    correlator: text("correlator"),
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    customerId: text("customer_id"),
    subscriptionId: text("subscription_id"),
    priceId: text("price_id"),
    status: text("status"),
    termsConsent: text("terms_consent"),
    expiresAtMs: integer("expires_at_ms"),
    verified: integer("verified").notNull().default(0),
    requestedGen: integer("requested_gen").notNull().default(1),
    reconciledGen: integer("reconciled_gen").notNull().default(0),
    checkedAtMs: integer("checked_at_ms"),
    nextAttemptAtMs: integer("next_attempt_at_ms").notNull().default(0),
    issue: text("issue"),
    ownerScanAfter: text("owner_scan_after"),
    observationRevision: integer("observation_revision").notNull().default(0),
    consentOfferVersion: text("consent_offer_version"),
  },
  (t) => [
    index("payment_checkout_sessions_attempt").on(t.attemptId),
    index("payment_checkout_sessions_account").on(t.accountId),
    index("payment_checkout_sessions_customer").on(t.customerId),
    index("payment_checkout_sessions_subscription").on(t.subscriptionId),
    index("payment_checkout_sessions_due")
      .on(t.nextAttemptAtMs)
      .where(sql`${t.requestedGen}>${t.reconciledGen}`),
  ],
);

export const paymentCancellationRequests = sqliteTable(
  "payment_cancellation_requests",
  {
    id: text("id").primaryKey().notNull(),
    accountId: text("account_id").notNull(),
    correlator: text("correlator").notNull(),
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    origin: text("origin").notNull(),
    priceId: text("price_id").notNull(),
    customerId: text("customer_id").notNull(),
    subscriptionId: text("subscription_id").notNull(),
    acceptedAtMs: integer("accepted_at_ms").notNull(),
    firstSentAtMs: integer("first_sent_at_ms"),
    firstReflectedAtMs: integer("first_reflected_at_ms"),
    status: text("status").notNull().default("pending"),
    confirmedAtMs: integer("confirmed_at_ms"),
    renewalScanAfter: text("renewal_scan_after"),
    renewalCheckedAtMs: integer("renewal_checked_at_ms"),
    renewalGen: integer("renewal_gen").notNull().default(0),
    nextAttemptAtMs: integer("next_attempt_at_ms").notNull().default(0),
    lease: text("lease"),
    leaseUntilMs: integer("lease_until_ms").notNull().default(0),
  },
  (t) => [
    uniqueIndex("payment_cancellation_subscription").on(
      t.stripeAccountId,
      t.livemode,
      t.subscriptionId,
    ),
    index("payment_cancel_account").on(t.accountId),
    index("payment_cancel_due")
      .on(t.nextAttemptAtMs)
      .where(sql`${t.status}='pending'`),
  ],
);

export const paymentCancellationRenewals = sqliteTable(
  "payment_cancellation_renewals",
  {
    requestId: text("request_id").notNull(),
    invoiceId: text("invoice_id").notNull(),
    finalizedAtMs: integer("finalized_at_ms"),
    paidAtMs: integer("paid_at_ms"),
    recordedAtMs: integer("recorded_at_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.invoiceId] })],
);

export const paymentOperationDispatches = sqliteTable(
  "payment_operation_dispatches",
  {
    id: text("id").primaryKey().notNull(),
    kind: text("kind").notNull(),
    operationId: text("operation_id").notNull(),
    allowedAtMs: integer("allowed_at_ms").notNull(),
    completedAtMs: integer("completed_at_ms"),
    result: text("result"),
    externalId: text("external_id"),
  },
  (t) => [index("payment_dispatch_operation").on(t.kind, t.operationId)],
);

export const paymentDeletionHandoff = sqliteTable("payment_deletion_handoff", {
  accountId: text("account_id").primaryKey().notNull(),
  requestedAtMs: integer("requested_at_ms").notNull(),
  updatedAtMs: integer("updated_at_ms").notNull(),
  requestedGen: integer("requested_gen").notNull().default(1),
  completedGen: integer("completed_gen").notNull().default(0),
});

export const paymentCheckoutRecovery = sqliteTable("payment_checkout_recovery", {
  id: integer("id").primaryKey().notNull(),
  stripeAccountId: text("stripe_account_id").notNull(),
  livemode: integer("livemode").notNull(),
  upperBound: integer("upper_bound").notNull(),
  lowerBound: integer("lower_bound").notNull().default(0),
  cursor: text("cursor"),
  expireOpen: integer("expire_open").notNull(),
  phase: text("phase").notNull().default("stripe"),
  purpose: text("purpose", { enum: ["restore", "retire"] })
    .notNull()
    .default("restore"),
  completedAtMs: integer("completed_at_ms"),
});
