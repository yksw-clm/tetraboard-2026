import {
  isPaidSubscriptionInvoice,
  isPaidSubscriptionLine,
  type InvoiceLineEvidence,
} from "../domain/paymentEvidence";
import { paidCoverage } from "../domain/subscription";
import type { PaymentInvoice, PaymentProcessor } from "./ports";
import { requireReconciliationBudget, type ReconciliationBudget } from "./reconciliationBudget";
import type { SubscriptionProgress } from "./subscriptionProgress";

type InvoiceScan = {
  processor: PaymentProcessor;
  subscriptionId: string;
  priceId: string;
  budget: ReconciliationBudget;
};

async function readInvoiceCoverage(scan: InvoiceScan, invoice: PaymentInvoice) {
  if (!isPaidSubscriptionInvoice(invoice)) return paidCoverage([]);
  const { processor, subscriptionId, priceId, budget } = scan;
  let coverage = paidCoverage([]);
  const includeLines = (lines: InvoiceLineEvidence[]) => {
    coverage = paidCoverage(
      lines.filter((line) => isPaidSubscriptionLine(line, subscriptionId, priceId)),
      coverage,
    );
  };

  includeLines(invoice.lines);
  let after = invoice.linesAfter;
  while (after !== null) {
    requireReconciliationBudget(budget);
    const page = await processor.listInvoiceLines(invoice.id, after, budget);
    includeLines(page.items);
    after = page.nextAfter;
  }
  return coverage;
}

function accumulateInvoice(
  progress: SubscriptionProgress,
  invoiceCoverage: ReturnType<typeof paidCoverage>,
) {
  const { paidThroughMs, firstPaidAtMs } = invoiceCoverage;
  if (paidThroughMs !== null)
    progress.paidThroughMs = Math.max(progress.paidThroughMs ?? paidThroughMs, paidThroughMs);
  if (firstPaidAtMs !== null)
    progress.firstPaidAtMs = Math.min(progress.firstPaidAtMs ?? firstPaidAtMs, firstPaidAtMs);
}

async function scanRecentInvoices(scan: InvoiceScan, progress: SubscriptionProgress) {
  for (;;) {
    requireReconciliationBudget(scan.budget);
    const page = await scan.processor.listPaidInvoices(
      scan.subscriptionId,
      progress.recentAfter,
      progress.latestInvoiceCreated,
      scan.budget,
    );
    for (const invoice of page.items) {
      requireReconciliationBudget(scan.budget);
      accumulateInvoice(progress, await readInvoiceCoverage(scan, invoice));
      progress.recentAfter = invoice.id;
      progress.recentNewestCreated = Math.max(
        progress.recentNewestCreated ?? invoice.created,
        invoice.created,
      );
    }
    if (page.nextAfter === null) {
      progress.latestInvoiceCreated = progress.recentNewestCreated ?? progress.latestInvoiceCreated;
      progress.recentComplete = true;
      return;
    }
  }
}

async function scanInvoiceHistory(scan: InvoiceScan, progress: SubscriptionProgress) {
  for (;;) {
    requireReconciliationBudget(scan.budget);
    const page = await scan.processor.listPaidInvoices(
      scan.subscriptionId,
      progress.historyAfter,
      null,
      scan.budget,
    );
    for (const invoice of page.items) {
      requireReconciliationBudget(scan.budget);
      accumulateInvoice(progress, await readInvoiceCoverage(scan, invoice));
      progress.historyAfter = invoice.id;
      progress.latestInvoiceCreated = Math.max(
        progress.latestInvoiceCreated ?? invoice.created,
        invoice.created,
      );
    }
    if (page.nextAfter === null) {
      progress.historyAfter = null;
      progress.historyComplete = true;
      return;
    }
  }
}

export async function scanSubscriptionInvoices(scan: InvoiceScan, progress: SubscriptionProgress) {
  if (!progress.recentComplete) await scanRecentInvoices(scan, progress);
  if (!progress.historyComplete) await scanInvoiceHistory(scan, progress);
}
