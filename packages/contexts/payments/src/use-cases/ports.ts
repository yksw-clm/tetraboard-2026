import type { MatchState, MembershipTerm, SubscriptionState } from "../domain/membership";
import type { PaidPeriod, PaymentAccount } from "../domain/subscription";
import type { WebhookReceipt } from "../domain/webhook";

export type StripeSubscription = SubscriptionState & {
  stripeCustomerId: string;
  correlator: string | null;
  hasPrice: boolean;
  currentPeriodEndMs: number | null;
};

export type SubscriptionSnapshot = SubscriptionState &
  MembershipTerm & {
    accountId: string | null;
    stripeCustomerId: string;
    correlator: string | null;
    matchState: MatchState;
    currentPeriodEndMs: number | null;
    paidThroughMs: number | null;
  };

export type SubscriptionLease = { token: string; generation: number; attempts: number };
export type SavedSubscription = {
  pending: boolean;
  matchState: MatchState;
  accountId: string | null;
  open: boolean;
  openMatchedCount: number;
};

export interface PaymentProcessor {
  readSubscription(id: string): Promise<StripeSubscription>;
  readPaidPeriods(id: string): Promise<PaidPeriod[]>;
  listSubscriptionIds(after: string | null): AsyncIterable<string>;
}

export interface PaymentStore {
  recordWebhook(receipt: WebhookReceipt): Promise<boolean>;
  requestReconciliation(id: string, nowMs: number): Promise<void>;
  claimSubscription(id: string, nowMs: number): Promise<SubscriptionLease | null>;
  findPaymentAccount(correlator: string): Promise<PaymentAccount | null>;
  saveSubscription(
    id: string,
    lease: SubscriptionLease,
    snapshot: SubscriptionSnapshot,
    nowMs: number,
  ): Promise<SavedSubscription | null>;
  failSubscription(
    id: string,
    lease: SubscriptionLease,
    nowMs: number,
    nextAttemptAtMs: number,
  ): Promise<void>;
  listDueSubscriptions(nowMs: number, limit: number): Promise<string[]>;
  purgeWebhookEvents(beforeMs: number): Promise<number>;
}

export interface MembershipReader {
  readMembershipTerms(ids: readonly string[]): Promise<Map<string, MembershipTerm[]>>;
}
