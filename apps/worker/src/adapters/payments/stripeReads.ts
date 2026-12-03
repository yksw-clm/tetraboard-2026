import { stripeObjectId } from "@tetraboard/context-payments";
import type Stripe from "stripe";

export class StripeReadResponseError extends Error {
  constructor(readonly statusCode?: number) {
    super("Invalid Stripe read response");
  }
}

export function stripeReadResponse<T>(response: T, valid: (value: T) => boolean): T {
  // stripe-node resolves JSON errors without a top-level error field.
  const status = (response as Stripe.Response<T> | null)?.lastResponse?.statusCode;
  if (typeof status !== "number" || !Number.isInteger(status)) throw new StripeReadResponseError();
  if (status < 200 || status >= 300) throw new StripeReadResponseError(status);
  if (!valid(response)) throw new StripeReadResponseError();
  return response;
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function stripeResource(value: unknown): value is Record<string, unknown> & { id: string } {
  return record(value) && typeof value.id === "string" && value.id.length > 0;
}

export function stripeModeResource(value: unknown): boolean {
  return stripeResource(value) && typeof value.livemode === "boolean";
}

function seconds(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function resourceReference(value: unknown) {
  return value === null || stripeObjectId(value) !== null;
}

function metadata(value: unknown) {
  return record(value) && Object.values(value).every((item) => typeof item === "string");
}

export function stripePage<T>(valid?: (row: T) => boolean) {
  return (page: Stripe.ApiList<T>): boolean =>
    page?.object === "list" &&
    Array.isArray(page.data) &&
    typeof page.has_more === "boolean" &&
    (!page.has_more || page.data.length > 0) &&
    page.data.every((row) => stripeResource(row) && (!valid || valid(row)));
}

export function nextPageAfter<T extends { id: string }>(page: { data: T[]; has_more: boolean }) {
  if (!page.has_more) return null;
  const last = page.data.at(-1);
  if (!last) throw new StripeReadResponseError();
  return last.id;
}

export async function* stripeRows<T extends { id: string }>(
  request: (after: string | undefined) => PromiseLike<Stripe.ApiList<T>>,
  after: string | undefined,
  valid?: (row: T) => boolean,
): AsyncIterable<T> {
  for (;;) {
    const page = stripeReadResponse(await request(after), stripePage(valid));
    const next = nextPageAfter(page);
    if (next && next === after) throw new StripeReadResponseError();
    yield* page.data;
    if (!next) return;
    after = next;
  }
}

export function stripeCheckoutAssociation(session: Stripe.Checkout.Session) {
  return (
    stripeModeResource(session) &&
    (session.client_reference_id === null || typeof session.client_reference_id === "string") &&
    (session.metadata === null || metadata(session.metadata))
  );
}

export function stripeSubscriptionCheckout(session: Stripe.Checkout.Session) {
  return stripeCheckoutAssociation(session) && resourceReference(session.subscription);
}

export function stripeCheckoutSession(session: Stripe.Checkout.Session) {
  return (
    stripeSubscriptionCheckout(session) &&
    resourceReference(session.customer) &&
    ["subscription", "payment", "setup"].includes(session.mode) &&
    (session.status === null || ["open", "complete", "expired"].includes(session.status)) &&
    seconds(session.expires_at) &&
    (session.consent === null ||
      (record(session.consent) &&
        (session.consent.terms_of_service === null ||
          session.consent.terms_of_service === "accepted"))) &&
    (session.status !== "open" ||
      ((session.currency === null || typeof session.currency === "string") &&
        (session.amount_total === null || Number.isSafeInteger(session.amount_total)) &&
        Array.isArray(session.payment_method_types) &&
        session.payment_method_types.every((method) => typeof method === "string")))
  );
}

export function stripeCheckoutLine(line: Stripe.LineItem) {
  return (
    (line.price === null || stripeResource(line.price)) &&
    (line.quantity === null || Number.isSafeInteger(line.quantity))
  );
}

export function stripeCustomerResponse(customer: Stripe.Customer | Stripe.DeletedCustomer) {
  return (
    stripeResource(customer) &&
    (customer.deleted === true || (customer.deleted === undefined && stripeModeResource(customer)))
  );
}

export function stripeSubscriptionItem(item: Stripe.SubscriptionItem) {
  return (
    stripeResource(item.price) &&
    (item.quantity === undefined || Number.isSafeInteger(item.quantity)) &&
    seconds(item.current_period_end)
  );
}

export function stripeSubscription(subscription: Stripe.Subscription) {
  return (
    stripeModeResource(subscription) &&
    stripeObjectId(subscription.customer) !== null &&
    metadata(subscription.metadata) &&
    [
      "active",
      "canceled",
      "incomplete",
      "incomplete_expired",
      "past_due",
      "paused",
      "trialing",
      "unpaid",
    ].includes(subscription.status) &&
    typeof subscription.cancel_at_period_end === "boolean" &&
    (subscription.ended_at === null || seconds(subscription.ended_at)) &&
    stripePage(stripeSubscriptionItem)(subscription.items)
  );
}

export function stripeInvoiceLine(line: Stripe.InvoiceLineItem) {
  const item = line.parent?.subscription_item_details;
  const price = line.pricing?.price_details;
  return (
    Number.isSafeInteger(line.amount) &&
    record(line.period) &&
    seconds(line.period.start) &&
    seconds(line.period.end) &&
    (line.parent === null ||
      (record(line.parent) &&
        (item === null ||
          (record(item) &&
            resourceReference(item.subscription) &&
            typeof item.proration === "boolean")))) &&
    (line.pricing === null ||
      (record(line.pricing) &&
        (price === undefined || (record(price) && stripeObjectId(price.price) !== null))))
  );
}

export function stripeInvoice(invoice: Stripe.Invoice) {
  const details = invoice.parent?.subscription_details;
  return (
    stripeModeResource(invoice) &&
    (invoice.status === null ||
      ["draft", "open", "paid", "uncollectible", "void"].includes(invoice.status)) &&
    Number.isSafeInteger(invoice.amount_paid) &&
    resourceReference(invoice.customer) &&
    (invoice.billing_reason === null || typeof invoice.billing_reason === "string") &&
    record(invoice.status_transitions) &&
    (invoice.status_transitions.paid_at === null || seconds(invoice.status_transitions.paid_at)) &&
    (invoice.status_transitions.finalized_at === null ||
      seconds(invoice.status_transitions.finalized_at)) &&
    (invoice.parent === null ||
      (record(invoice.parent) &&
        (details === null ||
          (record(details) && stripeObjectId(details.subscription) !== null)))) &&
    stripePage(stripeInvoiceLine)(invoice.lines)
  );
}
