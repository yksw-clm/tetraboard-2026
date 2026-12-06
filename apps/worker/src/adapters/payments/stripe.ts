import Stripe from "stripe";
import {
  stripeObjectId,
  ReconciliationBudgetExceeded,
  PaymentReconciliationError,
  type PaymentReconciliationErrorKind,
  requireReconciliationBudget,
  type InvoiceLineEvidence,
  type CheckoutConsent,
  type SubscriptionLease,
  type PaymentInvoice,
  type PaymentPage,
  type ReconciliationBudget,
  type PaymentProcessor,
  type StripeSubscription,
} from "@tetraboard/context-payments";
import {
  invoiceLinePriceId,
  invoiceLineSubscriptionItem,
  invoiceSubscriptionId,
  nextPageAfter,
  nonnegativeInteger,
  stripeInvoice,
  stripeInvoiceLine,
  stripePage,
  stripeReadResponse,
  StripeReadResponseError,
  stripeRows,
  stripeSubscription,
  stripeSubscriptionItem,
} from "./stripeReads";

export const paymentCorrelatorMetadataKey = "tb_ref";
export const stripePaymentApiVersion = "2026-11-18.endive";
const stripeRequestTimeoutMs = 10_000;

export function createStripeClient(secretKey: string) {
  return new Stripe(secretKey, {
    apiVersion: stripePaymentApiVersion,
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 0,
    timeout: stripeRequestTimeoutMs,
    telemetry: false,
  });
}

export function verifyStripeWebhook(
  client: Stripe,
  body: Uint8Array,
  signature: string,
  secret: string,
) {
  return client.webhooks.constructEventAsync(
    body,
    signature,
    secret,
    undefined,
    Stripe.createSubtleCryptoProvider(),
  );
}

export function stripeReadUnavailable(error: unknown) {
  if (error instanceof Stripe.errors.StripeConnectionError) return true;
  if (error instanceof StripeReadResponseError)
    return error.statusCode !== 401 && error.statusCode !== 403;
  const status = stripeErrorStatus(error);
  return (
    status === 429 ||
    (status ?? 0) >= 500 ||
    (status === undefined && error instanceof Stripe.errors.StripeAPIError)
  );
}

function stripeErrorStatus(error: unknown) {
  return error instanceof Stripe.errors.StripeError || error instanceof StripeReadResponseError
    ? error.statusCode
    : undefined;
}

export function stripeReconciliationError(
  error: unknown,
  checkMissingResource: boolean,
): PaymentReconciliationErrorKind {
  const status = stripeErrorStatus(error);
  if (status === 401 || status === 403) return "auth";
  if (
    checkMissingResource &&
    status === 404 &&
    error instanceof Stripe.errors.StripeError &&
    error.code === "resource_missing"
  )
    return "missing";
  return "other";
}

export async function budgetedStripeRequest<T>(
  budget: ReconciliationBudget,
  request: (options: Stripe.RequestOptions) => PromiseLike<T>,
  valid: (value: T) => boolean,
  checkMissingResource = false,
): Promise<T> {
  const remaining = requireReconciliationBudget(budget);
  try {
    return stripeReadResponse(
      await request({ timeout: Math.min(stripeRequestTimeoutMs, remaining) }),
      valid,
    );
  } catch (error) {
    // 予算で短くしたタイムアウトでは、直前までの進捗を保存します。
    if (
      remaining <= stripeRequestTimeoutMs &&
      error instanceof Stripe.errors.StripeConnectionError &&
      error.detail instanceof Error &&
      "code" in error.detail &&
      error.detail.code === "ETIMEDOUT"
    )
      throw new ReconciliationBudgetExceeded();
    throw new PaymentReconciliationError(stripeReconciliationError(error, checkMissingResource));
  }
}

export function invoiceLineEvidence(line: Stripe.InvoiceLineItem): InvoiceLineEvidence {
  return {
    amount: line.amount,
    priceId: invoiceLinePriceId(line) ?? null,
    subscriptionItem: invoiceLineSubscriptionItem(line) ?? null,
    startMs: line.period.start * 1000,
    endMs: line.period.end * 1000,
  };
}

function paymentInvoice(invoice: Stripe.Invoice): PaymentInvoice {
  return {
    id: invoice.id,
    status: invoice.status,
    amountPaid: invoice.amount_paid,
    paidAt: invoice.status_transitions?.paid_at ?? null,
    billingReason: invoice.billing_reason,
    finalizedAt: invoice.status_transitions?.finalized_at ?? null,
    customerId: stripeObjectId(invoice.customer),
    subscriptionId: invoiceSubscriptionId(invoice) ?? null,
    livemode: invoice.livemode,
    lines: invoice.lines.data.map(invoiceLineEvidence),
    linesAfter: nextPageAfter(invoice.lines),
  };
}

export class StripePaymentProcessor implements PaymentProcessor {
  constructor(
    private readonly client: Stripe,
    private readonly priceId: string,
    private readonly checkoutEntitlement?: (
      subscription: Stripe.Subscription,
      budget: ReconciliationBudget,
      lease: SubscriptionLease,
    ) => Promise<{ checkoutConsent: CheckoutConsent; priceId?: string; checkoutRetry?: boolean }>,
  ) {}

  async readSubscription(
    id: string,
    budget: ReconciliationBudget,
    lease: SubscriptionLease,
  ): Promise<StripeSubscription> {
    const subscription = await budgetedStripeRequest(
      budget,
      (options) => this.client.subscriptions.retrieve(id, {}, options),
      stripeSubscription,
      true,
    );
    if (subscription.id !== id) throw new Error("Unexpected Stripe subscription");
    const entitlement = await this.checkoutEntitlement?.(subscription, budget, lease);
    const priceId = entitlement?.priceId ?? this.priceId;
    const stripeCustomerId = stripeObjectId(subscription.customer);
    if (!stripeCustomerId) throw new Error("Missing Stripe customer");
    let currentPeriodEndMs: number | null = null;
    let items = subscription.items;
    for (;;) {
      for (const item of items.data) {
        if (item.price.id === priceId) {
          const endMs = item.current_period_end * 1000;
          currentPeriodEndMs = Math.max(currentPeriodEndMs ?? endMs, endMs);
        }
      }
      const after = nextPageAfter(items);
      if (after === null) break;
      items = await budgetedStripeRequest(
        budget,
        (options) =>
          this.client.subscriptionItems.list(
            { subscription: id, limit: 100, starting_after: after },
            options,
          ),
        stripePage(stripeSubscriptionItem),
      );
    }
    return {
      stripeCustomerId,
      livemode: subscription.livemode,
      createdAtMs: nonnegativeInteger(subscription.created) ? subscription.created * 1000 : null,
      cancelRequestedAtMs: nonnegativeInteger(subscription.canceled_at)
        ? subscription.canceled_at * 1000
        : null,
      checkoutConsent: entitlement?.checkoutConsent,
      checkoutRetry: entitlement?.checkoutRetry,
      correlator: subscription.metadata[paymentCorrelatorMetadataKey] ?? null,
      supporterPriceId: priceId,
      hasPrice: currentPeriodEndMs !== null,
      status: subscription.status,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      currentPeriodEndMs,
      endedAtMs: subscription.ended_at === null ? null : subscription.ended_at * 1000,
    };
  }

  async listPaidInvoices(
    id: string,
    after: string | null,
    budget: ReconciliationBudget,
  ): Promise<PaymentPage<PaymentInvoice>> {
    const page = await budgetedStripeRequest(
      budget,
      (options) =>
        this.client.invoices.list(
          {
            subscription: id,
            status: "paid",
            limit: 100,
            starting_after: after ?? undefined,
          },
          options,
        ),
      stripePage(stripeInvoice),
    );
    return { items: page.data.map(paymentInvoice), nextAfter: nextPageAfter(page) };
  }

  async listInvoiceLines(invoiceId: string, after: string, budget: ReconciliationBudget) {
    const page = await budgetedStripeRequest(
      budget,
      (options) =>
        this.client.invoices.listLineItems(
          invoiceId,
          { limit: 100, starting_after: after },
          options,
        ),
      stripePage(stripeInvoiceLine),
    );
    return { items: page.data.map(invoiceLineEvidence), nextAfter: nextPageAfter(page) };
  }

  async *listSubscriptionIds(after: string | null): AsyncIterable<string> {
    const subscriptions = stripeRows(
      (starting_after) =>
        this.client.subscriptions.list({
          status: "all",
          price: this.priceId,
          limit: 100,
          starting_after,
        }),
      after ?? undefined,
    );
    for await (const subscription of subscriptions) yield subscription.id;
  }
}
