import {
  isPaidSubscriptionInvoice,
  isPaidSubscriptionLine,
  type InvoiceLineEvidence,
} from "../domain/paymentEvidence";
import { paidCoverage } from "../domain/subscription";
import type { PaidSubscriptionInvoice, PaymentProcessor } from "./ports";
import { requireReconciliationBudget, type ReconciliationBudget } from "./reconciliationBudget";
import type { InvoiceProgress, SubscriptionProgress } from "./subscriptionProgress";

type InvoiceScan = {
  processor: PaymentProcessor;
  subscriptionId: string;
  priceId: string;
  budget: ReconciliationBudget;
  recordPaidInvoice?: (invoice: PaidSubscriptionInvoice) => Promise<void>;
};

function includeLines(scan: InvoiceScan, invoice: InvoiceProgress, lines: InvoiceLineEvidence[]) {
  const coverage = paidCoverage(
    lines.filter((line) => isPaidSubscriptionLine(line, scan.subscriptionId, scan.priceId)),
    invoice,
  );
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
    includeLines(scan, invoice, page.items);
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
    const page = await scan.processor.listPaidInvoices(
      scan.subscriptionId,
      progress.invoiceAfter,
      scan.budget,
    );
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
        progress.invoice = lineProgress;
        includeLines(scan, lineProgress, invoice.lines);
        await finishInvoice(scan, progress, lineProgress);
      } else {
        progress.invoiceAfter = invoice.id;
      }
    }
    if (page.nextAfter === null) {
      progress.invoicesComplete = true;
      return;
    }
  }
}
