import type { PaidPeriod } from "./subscription";

export type InvoiceEvidence = {
  status: string | null;
  amountPaid: number;
  paidAt: number | null;
  billingReason: string | null;
};

export type InvoiceLineEvidence = PaidPeriod & {
  amount: number;
  priceId: string | null;
  subscriptionItem: { subscriptionId: string | null; proration: boolean } | null;
};

export function isPaidSubscriptionInvoice(invoice: InvoiceEvidence): boolean {
  return (
    invoice.status === "paid" &&
    invoice.amountPaid > 0 &&
    invoice.paidAt !== null &&
    (invoice.billingReason === "subscription_create" ||
      invoice.billingReason === "subscription_cycle")
  );
}

export function isPaidSubscriptionLine(
  line: InvoiceLineEvidence,
  subscriptionId: string,
  priceId: string,
): boolean {
  return (
    line.subscriptionItem?.subscriptionId === subscriptionId &&
    line.subscriptionItem.proration !== true &&
    line.priceId === priceId &&
    line.amount > 0
  );
}
