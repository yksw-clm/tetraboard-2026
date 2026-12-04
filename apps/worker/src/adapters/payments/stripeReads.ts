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
  return record(value) && nonemptyId(value.id);
}

export function stripeModeResource(value: unknown): boolean {
  return stripeResource(value) && typeof value.livemode === "boolean";
}

export const nonnegativeInteger = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
export const currencyCode = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z]{3}$/.test(value);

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
    nonnegativeInteger(session.expires_at) &&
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
    (item.quantity == null || Number.isSafeInteger(item.quantity)) &&
    nonnegativeInteger(item.current_period_end)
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
    (subscription.ended_at === null || nonnegativeInteger(subscription.ended_at)) &&
    stripePage(stripeSubscriptionItem)(subscription.items)
  );
}

export function invoiceSubscriptionId(invoice: Stripe.Invoice) {
  const { parent } = invoice;
  if (parent === null) return null;
  if (!record(parent)) return undefined;
  if (parent.type === "subscription_details")
    return stripeObjectId(parent.subscription_details?.subscription) ?? undefined;
  if (parent.type === "quote_details" && nonemptyId(parent.quote_details?.quote)) return null;
  return undefined;
}

function nonemptyId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export const invoiceItemIdPattern = /^ii_[A-Za-z0-9_]{1,252}$/;
export const subscriptionIdPattern = /^sub_[A-Za-z0-9_]{1,251}$/;

function invoiceLineParent(line: Stripe.InvoiceLineItem) {
  const { parent } = line;
  if (parent === null) return null;
  if (!record(parent)) return undefined;
  const { type } = parent;
  if (type !== "invoice_item_details" && type !== "subscription_item_details") return undefined;
  const item = parent[type];
  if (
    !record(item) ||
    !(type === "invoice_item_details"
      ? nonemptyId(item.invoice_item)
      : nonemptyId(item.subscription_item)) ||
    (item.subscription !== null && !nonemptyId(item.subscription)) ||
    typeof item.proration !== "boolean"
  )
    return undefined;
  return {
    type,
    invoiceItem: item.invoice_item,
    subscriptionId: item.subscription,
    proration: item.proration,
  };
}

export function invoiceLineSubscriptionItem(line: Stripe.InvoiceLineItem) {
  const parent = invoiceLineParent(line);
  if (parent?.type !== "subscription_item_details") return parent === undefined ? undefined : null;
  return { subscriptionId: parent.subscriptionId, proration: parent.proration };
}

// The withdrawal scan needs affirmative absence. A missing field cannot prove detachment.
export function invoiceLineItemReference(line: Stripe.InvoiceLineItem) {
  const parent = invoiceLineParent(line);
  if (!parent) return parent;
  const { invoiceItem, subscriptionId } = parent;
  if (subscriptionId !== null && !subscriptionIdPattern.test(subscriptionId)) return undefined;
  if (invoiceItem === null) return null;
  if (!nonemptyId(invoiceItem) || !invoiceItemIdPattern.test(invoiceItem)) return undefined;
  return { id: invoiceItem, subscriptionId };
}

export function invoiceLinePriceId(line: Stripe.InvoiceLineItem) {
  const { pricing } = line;
  if (pricing === null) return null;
  if (!record(pricing) || pricing.type !== "price_details") return undefined;
  const { price_details } = pricing;
  if (price_details === undefined) return null;
  return record(price_details) ? (stripeObjectId(price_details.price) ?? undefined) : undefined;
}

export function stripeInvoiceLine(line: Stripe.InvoiceLineItem) {
  return (
    Number.isSafeInteger(line.amount) &&
    record(line.period) &&
    nonnegativeInteger(line.period.start) &&
    nonnegativeInteger(line.period.end) &&
    invoiceLineSubscriptionItem(line) !== undefined &&
    invoiceLinePriceId(line) !== undefined
  );
}

export function stripeInvoice(invoice: Stripe.Invoice) {
  return (
    stripeModeResource(invoice) &&
    (invoice.status === null ||
      ["draft", "open", "paid", "uncollectible", "void"].includes(invoice.status)) &&
    Number.isSafeInteger(invoice.amount_paid) &&
    resourceReference(invoice.customer) &&
    (invoice.billing_reason === null || typeof invoice.billing_reason === "string") &&
    record(invoice.status_transitions) &&
    (invoice.status_transitions.paid_at === null ||
      nonnegativeInteger(invoice.status_transitions.paid_at)) &&
    (invoice.status_transitions.finalized_at === null ||
      nonnegativeInteger(invoice.status_transitions.finalized_at)) &&
    invoiceSubscriptionId(invoice) !== undefined &&
    stripePage(stripeInvoiceLine)(invoice.lines)
  );
}
