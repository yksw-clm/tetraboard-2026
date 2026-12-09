import type { InvoiceEvidence, InvoiceLineEvidence } from "../domain/paymentEvidence";
import type { MatchState, MembershipTerm, SubscriptionState } from "../domain/membership";
import type { PaymentAccount } from "../domain/subscription";
import type { BadgePaymentPeriod } from "../domain/supporterBadge";
import type { WebhookReceipt } from "../domain/webhook";
import type { PaymentReconciliationErrorKind } from "./paymentReconciliationError";
import type { ReconciliationBudget } from "./reconciliationBudget";
import type { SubscriptionProgress } from "./subscriptionProgress";

export type CheckoutConsent = "legacy" | "accepted" | "pending" | "unverified";

export type StripeSubscription = SubscriptionState & {
  stripeCustomerId: string;
  correlator: string | null;
  hasPrice: boolean;
  supporterPriceId: string;
  currentPeriodEndMs: number | null;
  checkoutConsent?: CheckoutConsent;
  checkoutRetry?: boolean;
  livemode?: boolean;
  createdAtMs?: number | null;
  cancelRequestedAtMs?: number | null;
};

export type SubscriptionSnapshot = SubscriptionState &
  MembershipTerm & {
    accountId: string | null;
    stripeCustomerId: string;
    correlator: string | null;
    matchState: MatchState;
    currentPeriodEndMs: number | null;
    paidThroughMs: number | null;
    supporterPriceId?: string | null;
    checkoutConsent?: CheckoutConsent;
    checkoutRetry?: boolean;
    badgeScan?: { scanIds: string[]; invalid: boolean; createdAtMs: number | null };
  };

export type SubscriptionLease = {
  token: string;
  generation: number;
  attempts: number;
  progress: SubscriptionProgress | null;
};
export type PaymentPage<T> = { items: T[]; nextAfter: string | null };
export type PaymentInvoice = InvoiceEvidence & {
  id: string;
  lines: InvoiceLineEvidence[];
  linesAfter: string | null;
  finalizedAt?: number | null;
  customerId?: string | null;
  subscriptionId: string | null;
  livemode?: boolean;
};
export type PaidSubscriptionInvoice = {
  id: string;
  amountPaid: number;
  paidAtMs: number;
  periodStartMs: number;
  periodEndMs: number;
  billingReason?: string;
  finalizedAtMs?: number | null;
  customerId?: string | null;
  subscriptionId?: string | null;
  livemode?: boolean;
};

export type SavedSubscription = {
  pending: boolean;
  matchState: MatchState;
  accountId: string | null;
  open: boolean;
  openMatchedCount: number;
};

export interface PaymentProcessor {
  readSubscription(
    id: string,
    budget: ReconciliationBudget,
    lease: SubscriptionLease,
  ): Promise<StripeSubscription>;
  listPaidInvoices(
    id: string,
    after: string | null,
    budget: ReconciliationBudget,
  ): Promise<PaymentPage<PaymentInvoice>>;
  listInvoiceLines(
    invoiceId: string,
    after: string,
    budget: ReconciliationBudget,
  ): Promise<PaymentPage<InvoiceLineEvidence>>;
  listSubscriptionIds(after: string | null): AsyncIterable<string>;
}

export interface PaymentStore {
  recordWebhook(receipt: WebhookReceipt): Promise<boolean>;
  requestReconciliation(id: string, nowMs: number, source?: "stripe" | "known"): Promise<boolean>;
  claimSubscription(id: string, nowMs: number): Promise<SubscriptionLease | null>;
  findPaymentAccount(correlator: string): Promise<PaymentAccount | null>;
  scanPaymentAccounts(
    correlator: string,
    after: string | null,
    limit: number,
  ): Promise<{ account: PaymentAccount | null; nextAfter: string | null }>;
  restrictSubscription(
    id: string,
    lease: SubscriptionLease,
    subscription: StripeSubscription,
    nowMs: number,
  ): Promise<boolean>;
  releaseSupersededSubscription(
    id: string,
    lease: SubscriptionLease,
    nowMs: number,
  ): Promise<boolean>;
  saveSubscription(
    id: string,
    lease: SubscriptionLease,
    snapshot: SubscriptionSnapshot,
    nowMs: number,
  ): Promise<SavedSubscription | null>;
  recordPaidSubscriptionInvoice?(
    id: string,
    lease: SubscriptionLease,
    subscription: StripeSubscription,
    invoice: PaidSubscriptionInvoice,
    nowMs: number,
  ): Promise<void>;
  recordBadgePaymentPeriods?(
    id: string,
    lease: SubscriptionLease,
    subscription: StripeSubscription,
    scanId: string,
    periods: BadgePaymentPeriod[],
    nowMs: number,
  ): Promise<void>;
  checkpointSubscription(
    id: string,
    lease: SubscriptionLease,
    progress: SubscriptionProgress,
    nowMs: number,
    nextAttemptAtMs: number,
  ): Promise<boolean>;
  failSubscription(
    id: string,
    lease: SubscriptionLease,
    reason: PaymentReconciliationErrorKind,
    nowMs: number,
    nextAttemptAtMs: number,
  ): Promise<boolean>;
  listKnownSubscriptionIds(after: string | null): AsyncIterable<string>;
  listDueSubscriptions(nowMs: number, limit: number): Promise<string[]>;
}

export interface MembershipReader {
  readMembershipTerms(ids: readonly string[]): Promise<Map<string, MembershipTerm[]>>;
}
