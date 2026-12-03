import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const paymentPurchaseReviewEvidence = sqliteTable(
  "payment_purchase_review_evidence",
  {
    generation: integer("generation").primaryKey({ autoIncrement: true }),
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    accountId: text("account_id").notNull(),
    kind: text("kind", {
      enum: ["checkout_session", "paid_contracts", "duplicate_invoice"],
    }).notNull(),
    reference: text("reference").notNull(),
    counterpart: text("counterpart").notNull(),
    observedAtMs: integer("observed_at_ms").notNull(),
  },
  (t) => [
    uniqueIndex("payment_purchase_review_fact").on(
      t.stripeAccountId,
      t.livemode,
      t.accountId,
      t.kind,
      t.reference,
      t.counterpart,
    ),
    index("payment_purchase_review_generation").on(
      t.stripeAccountId,
      t.livemode,
      t.accountId,
      t.generation,
    ),
  ],
);

export const paymentPurchaseReviewResolutions = sqliteTable(
  "payment_purchase_review_resolutions",
  {
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    accountId: text("account_id").notNull(),
    generation: integer("generation").notNull(),
    resolvedBy: text("resolved_by").notNull(),
    resolvedAtMs: integer("resolved_at_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.stripeAccountId, t.livemode, t.accountId, t.generation] })],
);

export const paymentWithdrawalInvoices = sqliteTable(
  "payment_withdrawal_invoices",
  {
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    invoiceId: text("invoice_id").notNull(),
    accountId: text("account_id").notNull(),
    withdrawalRequestedAtMs: integer("withdrawal_requested_at_ms").notNull(),
    subscriptionId: text("subscription_id").notNull(),
    customerId: text("customer_id").notNull(),
    priceId: text("price_id").notNull(),
    paidAtMs: integer("paid_at_ms").notNull(),
    amountPaid: integer("amount_paid").notNull(),
    observedAtMs: integer("observed_at_ms").notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.stripeAccountId, t.livemode, t.invoiceId, t.accountId, t.withdrawalRequestedAtMs],
    }),
    index("payment_withdrawal_invoices_receipt").on(t.accountId, t.withdrawalRequestedAtMs),
  ],
);

export const paymentInvoiceObservations = sqliteTable(
  "payment_invoice_observations",
  {
    subscriptionId: text("subscription_id").notNull(),
    generation: integer("generation").notNull(),
    stripeAccountId: text("stripe_account_id").notNull(),
    livemode: integer("livemode").notNull(),
    invoiceId: text("invoice_id").notNull(),
    customerId: text("customer_id").notNull(),
    correlator: text("correlator").notNull(),
    priceId: text("price_id").notNull(),
    paidAtMs: integer("paid_at_ms").notNull(),
    amountPaid: integer("amount_paid").notNull(),
    periodStartMs: integer("period_start_ms").notNull(),
    periodEndMs: integer("period_end_ms").notNull(),
    billingReason: text("billing_reason"),
    finalizedAtMs: integer("finalized_at_ms"),
  },
  (t) => [
    primaryKey({
      columns: [t.subscriptionId, t.generation, t.stripeAccountId, t.livemode, t.invoiceId],
    }),
  ],
);
