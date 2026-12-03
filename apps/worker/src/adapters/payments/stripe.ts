import Stripe from "stripe";
import {
  stripeObjectId,
  type PaidPeriod,
  type PaymentProcessor,
  type StripeSubscription,
} from "@tetraboard/context-payments";

export const paymentCorrelatorMetadataKey = "tb_ref";

export function createStripeClient(secretKey: string) {
  return new Stripe(secretKey, {
    apiVersion: "2026-11-18.endive",
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 0,
    timeout: 10_000,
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

export class StripePaymentProcessor implements PaymentProcessor {
  constructor(
    private readonly client: Stripe,
    private readonly priceId: string,
  ) {}

  async readSubscription(id: string): Promise<StripeSubscription> {
    const subscription = await this.client.subscriptions.retrieve(id);
    const items = subscription.items.has_more
      ? this.client.subscriptionItems.list({ subscription: id, limit: 100 })
      : subscription.items.data;
    const stripeCustomerId = stripeObjectId(subscription.customer);
    if (!stripeCustomerId) throw new Error("Missing Stripe customer");
    let currentPeriodEndMs: number | null = null;
    for await (const item of items) {
      if (item.price.id === this.priceId) {
        const endMs = item.current_period_end * 1000;
        currentPeriodEndMs = Math.max(currentPeriodEndMs ?? endMs, endMs);
      }
    }
    return {
      stripeCustomerId,
      correlator: subscription.metadata[paymentCorrelatorMetadataKey] ?? null,
      hasPrice: currentPeriodEndMs !== null,
      status: subscription.status,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      currentPeriodEndMs,
      endedAtMs: subscription.ended_at === null ? null : subscription.ended_at * 1000,
    };
  }

  async readPaidPeriods(id: string): Promise<PaidPeriod[]> {
    const invoices = this.client.invoices.list({
      subscription: id,
      status: "paid",
      limit: 100,
    });
    const periods: PaidPeriod[] = [];
    for await (const invoice of invoices) {
      if (invoice.status !== "paid") continue;
      for await (const line of this.invoiceLines(invoice)) {
        const lineSubscription =
          line.parent?.subscription_item_details?.subscription ??
          line.parent?.invoice_item_details?.subscription;
        if (
          lineSubscription === id &&
          stripeObjectId(line.pricing?.price_details?.price) === this.priceId
        ) {
          periods.push({ startMs: line.period.start * 1000, endMs: line.period.end * 1000 });
        }
      }
    }
    return periods;
  }

  private async *invoiceLines(invoice: Stripe.Invoice): AsyncIterable<Stripe.InvoiceLineItem> {
    if (invoice.lines.has_more) {
      yield* this.client.invoices.listLineItems(invoice.id, { limit: 100 });
    } else {
      yield* invoice.lines.data;
    }
  }

  async *listSubscriptionIds(after: string | null): AsyncIterable<string> {
    const subscriptions = this.client.subscriptions.list({
      status: "all",
      price: this.priceId,
      limit: 100,
      starting_after: after ?? undefined,
    });
    for await (const subscription of subscriptions) yield subscription.id;
  }
}
