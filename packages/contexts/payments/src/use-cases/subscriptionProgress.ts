import type { PaidCoverage } from "../domain/subscription";

export type InvoiceProgress = PaidCoverage & {
  id: string;
  after: string | null;
  paidAtMs?: number;
  amountPaid?: number;
  billingReason?: string;
  finalizedAtMs?: number | null;
  customerId?: string | null;
  subscriptionId?: string | null;
  livemode?: boolean;
};

export type SubscriptionProgress = PaidCoverage & {
  generation: number;
  invoiceAfter: string | null;
  invoicesComplete: boolean;
  invoice: InvoiceProgress | null;
  accountAfter: string | null;
  accountCorrelator: string | null;
  badgeScan?: { checkpoints: string[]; identity: string; invalid: boolean };
};

export function startSubscriptionProgress(
  previous: SubscriptionProgress | null,
  generation: number,
): SubscriptionProgress {
  if (previous?.generation === generation) return previous;
  return {
    paidThroughMs: null,
    firstPaidAtMs: null,
    generation,
    invoiceAfter: null,
    invoicesComplete: false,
    invoice: null,
    accountAfter: null,
    accountCorrelator: null,
  };
}
