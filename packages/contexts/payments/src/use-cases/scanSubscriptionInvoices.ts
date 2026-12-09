import {
  isPaidSubscriptionInvoice,
  isPaidSubscriptionLine,
  type InvoiceLineEvidence,
} from "../domain/paymentEvidence";
import { paidCoverage } from "../domain/subscription";
import type { BadgePaymentPeriod } from "../domain/supporterBadge";
import type { PaidSubscriptionInvoice, PaymentProcessor } from "./ports";
import { requireReconciliationBudget, type ReconciliationBudget } from "./reconciliationBudget";
import type { InvoiceProgress, SubscriptionProgress } from "./subscriptionProgress";

type InvoiceScan = {
  processor: PaymentProcessor;
  subscriptionId: string;
  priceId: string;
  budget: ReconciliationBudget;
  recordPaidInvoice?: (invoice: PaidSubscriptionInvoice) => Promise<void>;
  badgeScope?: {
    customerId: string;
    livemode: boolean;
    record: (periods: BadgePaymentPeriod[]) => Promise<void>;
  };
};

async function includeLines(
  scan: InvoiceScan,
  progress: SubscriptionProgress,
  invoice: InvoiceProgress,
  lines: InvoiceLineEvidence[],
) {
  const matching = lines.filter((line) =>
    isPaidSubscriptionLine(line, scan.subscriptionId, scan.priceId),
  );
  const badge = scan.badgeScope;
  if (badge && progress.badgeScan && matching.length) {
    if (invoice.customerId !== badge.customerId || invoice.livemode !== badge.livemode) {
      progress.badgeScan.invalid = true;
    } else if (invoice.paidAtMs !== undefined) {
      const paidAtMs = invoice.paidAtMs;
      const initial = invoice.billingReason === "subscription_create";
      const periods = matching.flatMap(({ startMs, endMs }) => {
        const start = Math.max(startMs, paidAtMs);
        return start < endMs ? [{ startMs: start, endMs, initial }] : [];
      });
      if (periods.length) await badge.record(periods);
    }
  }
  const coverage = paidCoverage(matching, invoice);
  invoice.paidThroughMs = coverage.paidThroughMs;
  invoice.firstPaidAtMs = coverage.firstPaidAtMs;
}

async function finishInvoice(
  scan: InvoiceScan,
  progress: SubscriptionProgress,
  invoice: InvoiceProgress,
) {
  while (invoice.after !== null) {
    requireReconciliationBudget(scan.budget);
    const page = await scan.processor.listInvoiceLines(invoice.id, invoice.after, scan.budget);
    if (page.nextAfter === invoice.after) throw new Error("Invoice line cursor did not advance");
    await includeLines(scan, progress, invoice, page.items);
    invoice.after = page.nextAfter;
  }
  const { paidThroughMs, firstPaidAtMs, paidAtMs, amountPaid, billingReason, finalizedAtMs } =
    invoice;
  if (
    paidThroughMs !== null &&
    firstPaidAtMs !== null &&
    paidAtMs !== undefined &&
    amountPaid !== undefined
  )
    await scan.recordPaidInvoice?.({
      id: invoice.id,
      amountPaid,
      paidAtMs,
      periodStartMs: firstPaidAtMs,
      periodEndMs: paidThroughMs,
      billingReason,
      finalizedAtMs,
      customerId: invoice.customerId,
      subscriptionId: invoice.subscriptionId,
      livemode: invoice.livemode,
    });
  if (paidThroughMs !== null)
    progress.paidThroughMs = Math.max(progress.paidThroughMs ?? paidThroughMs, paidThroughMs);
  if (firstPaidAtMs !== null)
    progress.firstPaidAtMs = Math.min(progress.firstPaidAtMs ?? firstPaidAtMs, firstPaidAtMs);
  progress.invoiceAfter = invoice.id;
  progress.invoice = null;
}

export async function scanSubscriptionInvoices(scan: InvoiceScan, progress: SubscriptionProgress) {
  if (progress.invoicesComplete) return;
  if (progress.invoice) await finishInvoice(scan, progress, progress.invoice);
  for (;;) {
    requireReconciliationBudget(scan.budget);
    const after = progress.invoiceAfter;
    const page = await scan.processor.listPaidInvoices(scan.subscriptionId, after, scan.budget);
    for (const invoice of page.items) {
      requireReconciliationBudget(scan.budget);
      if (invoice.subscriptionId === scan.subscriptionId && isPaidSubscriptionInvoice(invoice)) {
        const lineProgress = {
          id: invoice.id,
          after: invoice.linesAfter,
          paidThroughMs: null,
          firstPaidAtMs: null,
          paidAtMs: invoice.paidAt! * 1000,
          amountPaid: invoice.amountPaid,
          billingReason: invoice.billingReason ?? undefined,
          finalizedAtMs: invoice.finalizedAt == null ? null : invoice.finalizedAt * 1000,
          customerId: invoice.customerId,
          subscriptionId: invoice.subscriptionId,
          livemode: invoice.livemode,
        };
        await includeLines(scan, progress, lineProgress, invoice.lines);
        progress.invoice = lineProgress;
        await finishInvoice(scan, progress, lineProgress);
      } else {
        if (progress.badgeScan && isPaidSubscriptionInvoice(invoice))
          progress.badgeScan.invalid = true;
        progress.invoiceAfter = invoice.id;
      }
    }
    if (page.nextAfter === null) {
      progress.invoicesComplete = true;
      return;
    }
    if (page.nextAfter === after || page.nextAfter !== progress.invoiceAfter)
      throw new Error("Invoice cursor did not advance");
  }
}
