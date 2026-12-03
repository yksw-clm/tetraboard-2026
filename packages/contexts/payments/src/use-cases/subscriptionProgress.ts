import type { PaidCoverage } from "../domain/subscription";

export type InvoiceProgress = PaidCoverage & {
  id: string;
  after: string | null;
  paidAtMs?: number;
  amountPaid?: number;
};

export type SubscriptionProgress = PaidCoverage & {
  generation: number;
  invoiceAfter: string | null;
  invoicesComplete: boolean;
  invoice: InvoiceProgress | null;
  accountAfter: string | null;
  accountCorrelator: string | null;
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
