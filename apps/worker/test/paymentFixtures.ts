import type { ReconciliationCursor } from "@tetraboard/context-payments";
import { applyD1Migrations, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env as bindings } from "cloudflare:workers";
import Stripe from "stripe";
import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import { paymentConfig } from "../src/adapters/payments/config";
import { createStripeClient } from "../src/adapters/payments/stripe";
import {
  checkStripeAccountBinding,
  createPaymentReconciler,
} from "../src/adapters/payments/stripeAccountBinding";
import { createPaymentCorrelator } from "../src/adapters/payments/correlator";
import worker from "../src/worker";
import { accountFixture, markGoogleSession, origin } from "./accountFixtures";

const testBindings = bindings as typeof bindings & {
  PAYMENT_TEST_DB: D1Database;
  TEST_PAYMENT_CONFIG: {
    STRIPE_SECRET_KEY: string;
    STRIPE_WEBHOOK_SECRET: string;
    PAYMENT_CORRELATION_SECRET: string;
    STRIPE_PRICE_ID: string;
    PAYMENT_ACCOUNT_SETUP_ID: string;
  };
  TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
};
const { PAYMENT_ACCOUNT_SETUP_ID: setupId, ...paymentBindings } = testBindings.TEST_PAYMENT_CONFIG;
export const env = {
  ...bindings,
  ...paymentBindings,
  PAYMENT_ACCOUNT_SETUP_ID: "",
  APP_DB: testBindings.PAYMENT_TEST_DB,
};
export const db = env.APP_DB;
export const priceId = env.STRIPE_PRICE_ID;
export const stripeAccountId = setupId;
export const customerId = "cus_fixture";
export const webhookPath = "/api/payments/stripe/webhook";
export const adminPath = "/api/admin/payments/reconcile";
export const supporterPath = "/api/account/supporter";

export function paymentFixtures({ recorded = true } = {}) {
  beforeAll(() => applyD1Migrations(db, testBindings.TEST_MIGRATIONS));
  beforeEach(async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected fetch in payment test"));
    await clearPayments();
    await db
      .prepare(`UPDATE oauth_write_boundary SET phase='open',opened_at_ms=0,
      database_id=?,sealed_at_ms=NULL WHERE id=1`)
      .bind(env.OAUTH_WRITE_DB_ID)
      .run();
    await db.prepare("DELETE FROM payment_stripe_accounts").run();
    if (recorded) {
      await db
        .prepare("INSERT INTO payment_stripe_accounts VALUES (1, ?, 0, 1)")
        .bind(stripeAccountId)
        .run();
    }
  });
  afterEach(() => vi.restoreAllMocks());
}

export async function verifiedPaymentReconciler() {
  const config = paymentConfig(env)!;
  const binding = await checkStripeAccountBinding(db, config, createStripeClient(config.secretKey));
  if (binding.status !== "matched") throw new Error("Stripe fixture account did not match");
  return createPaymentReconciler(binding);
}

export async function clearPayments() {
  await db.batch([
    db.prepare("DELETE FROM payment_webhook_events"),
    db.prepare("DELETE FROM payment_subscriptions"),
    db.prepare("DELETE FROM payment_accounts"),
    db.prepare("DELETE FROM payment_reconciliation_runs"),
    db.prepare("DELETE FROM payment_checkout_recovery"),
    db.prepare("DELETE FROM payment_checkout_confirmations"),
    db.prepare("DELETE FROM payment_checkout_sessions"),
    db.prepare("DELETE FROM payment_checkout_attempts"),
    db.prepare("DELETE FROM payment_operation_dispatches"),
    db.prepare("DELETE FROM payment_cancellation_renewals"),
    db.prepare("DELETE FROM payment_cancellation_requests"),
    db.prepare("DELETE FROM payment_deletion_handoff"),
    db.prepare("DELETE FROM payment_withdrawal_work"),
    db.prepare("DELETE FROM payment_withdrawal_refunds"),
    db.prepare("DELETE FROM payment_withdrawal_reviews"),
    db.prepare("DELETE FROM payment_withdrawal_item_deletions"),
    db.prepare("DELETE FROM payment_purchase_review_evidence"),
    db.prepare("DELETE FROM payment_purchase_review_resolutions"),
    db.prepare("DELETE FROM payment_withdrawal_invoices"),
    db.prepare("DELETE FROM payment_invoice_observations"),
    db.prepare("DELETE FROM payment_badge_history"),
    db.prepare("DELETE FROM payment_badge_periods"),
    db.prepare("DELETE FROM supporter_badge_visibility"),
  ]);
}

export function webRequest(
  path: string,
  init?: RequestInit,
  bindings: Env & { STRIPE_PRICE_ID?: string } = env,
) {
  const context = createExecutionContext();
  const response = worker.fetch(new Request(origin + path, init), bindings, context);
  return { response, settled: () => waitOnExecutionContext(context) };
}

export async function paymentAccount() {
  const account = await accountFixture(true, undefined, db);
  const ref = await createPaymentCorrelator(env.PAYMENT_CORRELATION_SECRET)(account.id);
  return { ...account, ref };
}

export async function adminAccount() {
  const account = await paymentAccount();
  await markGoogleSession(account.token, db);
  const adminEnv = { ...env, ADMIN_ACCOUNT_IDS: JSON.stringify([account.id]) };
  return {
    ...account,
    async reconcile(after?: string | null | ReconciliationCursor) {
      return webRequest(
        adminPath,
        {
          method: "POST",
          headers: account.headers,
          body:
            after === undefined
              ? undefined
              : JSON.stringify(after && typeof after === "object" ? after : { after }),
        },
        adminEnv,
      ).response;
    },
    adminEnv,
  };
}

export async function markDeleted(id: string) {
  await db
    .prepare(`INSERT INTO deleted_accounts
    (id, requested_at_ms, completed_at_ms, receipt_hash) VALUES (?, ?, ?, ?)`)
    .bind(id, Date.now(), Date.now(), `receipt-${id}`)
    .run();
}

export function subscriptionRow(id: string) {
  return db.prepare("SELECT * FROM payment_subscriptions WHERE subscription_id=?").bind(id).first();
}

export async function tableCount(table: string) {
  return db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first<number>("count");
}

type FixtureEvent = {
  id: string;
  created?: number;
  type: string;
  livemode: boolean;
  data: { object: Record<string, unknown> };
};

export function subscriptionEvent(
  id: string,
  subscription: string,
  type = "customer.subscription.created",
) {
  return {
    id,
    type,
    livemode: false,
    data: { object: { id: subscription, status: "incomplete" } },
  };
}

export async function signedRequest(
  event: FixtureEvent,
  { secret = env.STRIPE_WEBHOOK_SECRET, timestamp = Math.floor(Date.now() / 1000) } = {},
) {
  const body = JSON.stringify(event);
  const client = new Stripe(env.STRIPE_SECRET_KEY);
  const signature = await client.webhooks.generateTestHeaderStringAsync({
    payload: body,
    secret,
    timestamp,
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
  });
  return { body, signature };
}

export async function postEvent(event: FixtureEvent) {
  const { body, signature } = await signedRequest(event);
  return webRequest(webhookPath, {
    method: "POST",
    body,
    headers: { "Stripe-Signature": signature },
  });
}

export async function completeEvent(event: FixtureEvent) {
  const request = await postEvent(event);
  expect((await request.response).status).toBe(200);
  await request.settled();
}

type FixtureSubscription = {
  id: string;
  customer: string;
  livemode: boolean;
  status: Stripe.Subscription["status"];
  metadata: Stripe.Subscription["metadata"];
  cancel_at_period_end: boolean;
  ended_at: number | null;
  items: {
    data: (Pick<Stripe.SubscriptionItem, "id" | "current_period_end"> & {
      price: Pick<Stripe.Price, "id">;
    })[];
    has_more: boolean;
  };
};

export function subscription(id: string, ref?: string, price = priceId): FixtureSubscription {
  return {
    id,
    status: "active",
    customer: customerId,
    livemode: false,
    metadata: ref ? { tb_ref: ref } : {},
    cancel_at_period_end: false,
    ended_at: null,
    items: list([{ id: "si_fixture", price: { id: price }, current_period_end: 2_900_000_000 }]),
  };
}

type FixtureLine = Pick<Stripe.InvoiceLineItem, "id" | "parent" | "period" | "pricing" | "amount">;

export function line(
  sub: string,
  start: number,
  end: number,
  { price = priceId, id = "il_fixture", proration = false, amount = 480 } = {},
): FixtureLine {
  return {
    id,
    amount,
    parent: {
      type: "subscription_item_details",
      invoice_item_details: null,
      subscription_item_details: {
        subscription: sub,
        subscription_item: "si_fixture",
        invoice_item: null,
        proration,
        proration_details: null,
      },
    },
    pricing: {
      type: "price_details",
      price_details: { price, product: "prod_fixture" },
      unit_amount_decimal: null,
    },
    period: { start, end },
  };
}

export function list<T>(data: T[], has_more = false) {
  return { object: "list", data, has_more };
}

export function invoice(id: string, data: FixtureLine[], hasMore = false) {
  const created = data[0]?.period.start ?? 1;
  return {
    id,
    object: "invoice",
    status: "paid",
    amount_paid: 480,
    customer: customerId,
    livemode: false,
    parent: data[0]?.parent?.subscription_item_details?.subscription
      ? {
          type: "subscription_details",
          subscription_details: {
            subscription: data[0].parent.subscription_item_details.subscription,
          },
        }
      : null,
    created,
    billing_reason: "subscription_cycle",
    status_transitions: { paid_at: created as number | null, finalized_at: null as number | null },
    lines: list(data, hasMore),
  };
}

export function stripeHttp(handle: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
  return vi.mocked(fetch).mockImplementation(async (request, init) => {
    const url = new URL(request instanceof Request ? request.url : request);
    expect(url.origin).toBe("https://api.stripe.com");
    expect(new Headers(init?.headers).get("Stripe-Version")).toBe("2026-11-18.endive");
    return handle(url, init);
  });
}

export function stripeRequestPaths() {
  return vi.mocked(fetch).mock.calls.map(([url]) => new URL(String(url)).pathname);
}

export function stripeReconciliationHttp(handle: Parameters<typeof stripeHttp>[0]) {
  return stripeHttp((url, init) => {
    if (url.pathname === "/v1/account") return Response.json({ id: stripeAccountId });
    if (url.pathname === `/v1/prices/${priceId}`)
      return Response.json({ id: priceId, livemode: false });
    if (url.pathname === "/v1/checkout/sessions" && url.searchParams.has("subscription"))
      return Response.json(list([]));
    return handle(url, init);
  });
}

function stripePage<T extends { id: string }>(rows: T[], after: string | null, limit: number) {
  const index = after === null ? -1 : rows.findIndex(({ id }) => id === after);
  if (after !== null && index < 0)
    return Response.json({ error: { type: "invalid_request_error" } }, { status: 400 });
  const start = index + 1;
  return Response.json(list(rows.slice(start, start + limit), start + limit < rows.length));
}

export function installStripe(
  subscriptions: Record<string, FixtureSubscription>,
  paid: Record<string, ReturnType<typeof invoice>[]>,
  subscriptionPageSize = 2,
) {
  return stripeReconciliationHttp((url) => {
    const after = url.searchParams.get("starting_after");
    if (url.pathname === "/v1/subscriptions") {
      expect(url.searchParams.get("status")).toBe("all");
      expect(url.searchParams.get("price")).toBe(priceId);
      expect(url.searchParams.get("limit")).toBe("100");
      const matching = Object.values(subscriptions).filter(({ items }) =>
        items.data.some((item) => item.price.id === priceId),
      );
      return stripePage(matching, after, subscriptionPageSize);
    }
    if (url.pathname === "/v1/invoices") {
      expect(url.searchParams.get("status")).toBe("paid");
      expect(url.searchParams.get("limit")).toBe("100");
      expect(url.searchParams.has("created[gte]")).toBe(false);
      const invoices = paid[url.searchParams.get("subscription") ?? ""] ?? [];
      return stripePage(invoices, after, 2);
    }
    const id = url.pathname.slice("/v1/subscriptions/".length);
    expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
    expect(subscriptions[id]).toBeDefined();
    return Response.json(subscriptions[id]);
  });
}
