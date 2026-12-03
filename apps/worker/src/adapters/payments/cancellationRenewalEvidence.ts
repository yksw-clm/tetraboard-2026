import { isPaidSubscriptionLine, stripeObjectId } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { invoiceLineEvidence } from "./stripe";
import {
  nextPageAfter,
  stripeInvoice,
  stripeInvoiceLine,
  stripePage,
  stripeReadResponse,
} from "./stripeReads";
import type { Cancellation } from "./supporterContracts";
import { stripeScope, type SupporterConnection } from "./supporterAccess";

export const mergeCancellationRenewalSql = `ON CONFLICT(request_id,invoice_id) DO UPDATE SET
  finalized_at_ms=COALESCE(payment_cancellation_renewals.finalized_at_ms,excluded.finalized_at_ms),
  paid_at_ms=COALESCE(payment_cancellation_renewals.paid_at_ms,excluded.paid_at_ms)`;

export async function scanCancellationRenewals(
  connection: SupporterConnection,
  request: Cancellation,
  lease: string,
  observedAt: number,
) {
  const page = stripeReadResponse(
    await connection.stripe.invoices.list({
      subscription: request.subscription_id,
      limit: 100,
      starting_after: request.renewal_scan_after ?? undefined,
    }),
    stripePage(stripeInvoice),
  );
  for (const invoice of page.data)
    await recordRenewal(connection, request, invoice, lease, observedAt);
  const cursor = nextPageAfter(page);
  await connection.db
    .prepare(`UPDATE payment_cancellation_requests SET renewal_scan_after=?1,renewal_checked_at_ms=?2
    WHERE id=?3 AND renewal_gen=?4 AND renewal_scan_after IS ?5 AND lease=?6 AND lease_until_ms>=?7`)
    .bind(
      cursor,
      cursor ? null : Date.now(),
      request.id,
      request.renewal_gen,
      request.renewal_scan_after,
      lease,
      Date.now(),
    )
    .run();
}

async function recordRenewal(
  connection: SupporterConnection,
  request: Cancellation,
  invoice: Stripe.Invoice,
  lease: string,
  observedAt: number,
) {
  if (
    invoice.billing_reason !== "subscription_cycle" ||
    invoice.livemode !== connection.livemode ||
    stripeObjectId(invoice.customer) !== request.customer_id ||
    stripeObjectId(invoice.parent?.subscription_details?.subscription) !== request.subscription_id
  )
    return;
  const floor = Math.floor(request.accepted_at_ms / 1000) * 1000;
  const finalizedAt = invoice.status_transitions?.finalized_at;
  const paidAt = invoice.status_transitions?.paid_at;
  const finalized = finalizedAt == null ? null : finalizedAt * 1000;
  const paid =
    invoice.status === "paid" && invoice.amount_paid > 0 && paidAt != null ? paidAt * 1000 : null;
  const overlaps =
    (finalized !== null && finalized >= floor && finalized <= observedAt) ||
    (paid !== null && paid >= floor);
  if (!overlaps || !(await hasRenewalPrice(connection, request, invoice))) return;
  await connection.db
    .prepare(`INSERT INTO payment_cancellation_renewals
    (request_id,invoice_id,finalized_at_ms,paid_at_ms,recorded_at_ms)
    SELECT id,?1,?2,?3,?4 FROM payment_cancellation_requests
    WHERE id=?5 AND lease=?6 AND lease_until_ms>=?4 AND renewal_gen=?7
      AND stripe_account_id=?8 AND livemode=?9 AND subscription_id=?10 AND customer_id=?11
      AND price_id=?12 AND account_id=?13 AND correlator=?14 AND status<>'withdrawn'
    ${mergeCancellationRenewalSql}`)
    .bind(
      invoice.id,
      finalized,
      paid,
      Date.now(),
      request.id,
      lease,
      request.renewal_gen,
      ...stripeScope(connection),
      request.subscription_id,
      request.customer_id,
      request.price_id,
      request.account_id,
      request.correlator,
    )
    .run();
}

async function hasRenewalPrice(
  connection: SupporterConnection,
  request: Cancellation,
  invoice: Stripe.Invoice,
) {
  let page = invoice.lines;
  for (;;) {
    if (
      page.data.some((line) =>
        isPaidSubscriptionLine(
          invoiceLineEvidence(line),
          request.subscription_id,
          request.price_id,
        ),
      )
    )
      return true;
    const after = nextPageAfter(page);
    if (!after) return false;
    page = stripeReadResponse(
      await connection.stripe.invoices.listLineItems(invoice.id, {
        limit: 100,
        starting_after: after,
      }),
      stripePage(stripeInvoiceLine),
    );
  }
}
