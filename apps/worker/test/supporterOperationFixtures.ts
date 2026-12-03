import type { SupporterOffer, SupporterManagement } from "@tetraboard/protocol";
import { beforeEach, expect } from "vitest";
import {
  customerId,
  db,
  env,
  paymentAccount,
  paymentFixtures,
  priceId,
  stripeAccountId,
  stripeHttp,
  supporterPath,
  webRequest,
} from "./paymentFixtures";

export function supporterOperationFixtures() {
  paymentFixtures();
  beforeEach(async () => {
    await db.batch([
      db.prepare("DELETE FROM payment_checkout_recovery"),
      db.prepare("DELETE FROM payment_checkout_confirmations"),
      db.prepare("DELETE FROM payment_checkout_sessions"),
      db.prepare("DELETE FROM payment_checkout_attempts"),
      db.prepare("DELETE FROM payment_operation_dispatches"),
      db.prepare("DELETE FROM payment_cancellation_renewals"),
      db.prepare("DELETE FROM payment_cancellation_requests"),
      db.prepare("DELETE FROM payment_deletion_handoff"),
      db
        .prepare(
          "UPDATE oauth_write_boundary SET phase='open',opened_at_ms=0,database_id=?,sealed_at_ms=NULL WHERE id=1",
        )
        .bind(env.OAUTH_WRITE_DB_ID),
    ]);
  });
}

export async function registered() {
  const account = await paymentAccount();
  await db
    .prepare(`INSERT INTO account (id,accountId,providerId,userId,createdAt,updatedAt)
    VALUES (?,?,'google',?,0,0)`)
    .bind(crypto.randomUUID(), account.id, account.id)
    .run();
  return account;
}
type Account = Awaited<ReturnType<typeof registered>>;

export function fixtureEnv(account: Account): Env {
  return {
    ...env,
    SUPPORTER_CHECKOUT_ENABLED: "true",
    SUPPORTER_SANDBOX_ACCOUNT_ID: account.id,
  } as unknown as Env;
}

const price = {
  id: priceId,
  livemode: false,
  active: true,
  type: "recurring",
  currency: "jpy",
  unit_amount: 480,
  billing_scheme: "per_unit",
  tax_behavior: "inclusive",
  recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
  product: { id: "prod_fixture", active: true, livemode: false, name: "TetraBoard サポーター" },
};
export const checkoutSession = "cs_test_fixture";
export function post(
  account: Account,
  path: string,
  data: unknown,
  settings = env as Env,
  origin: string = env.APP_ORIGIN,
) {
  return webRequest(
    `${supporterPath}/${path}`,
    {
      method: "POST",
      headers: { ...account.headers, Origin: origin },
      body: JSON.stringify(data),
    },
    settings,
  ).response;
}

export async function offer(account: Account, settings = env as Env) {
  const response = await webRequest(
    `${supporterPath}/offer`,
    { headers: account.headers },
    settings,
  ).response;
  expect(response.status).toBe(200);
  return response.json<SupporterOffer>();
}

export async function management(account: Account, settings = env as Env) {
  const response = await webRequest(
    `${supporterPath}/cancel`,
    { headers: account.headers },
    settings,
  ).response;
  expect(response.status).toBe(200);
  return response.json<SupporterManagement>();
}

export function stripeOperationFixture(
  handle: (url: URL, init?: RequestInit) => Response | Promise<Response>,
) {
  return stripeHttp((url, init) => {
    if (url.pathname === "/v1/account") return Response.json({ id: stripeAccountId });
    if (url.pathname === `/v1/prices/${priceId}`) return Response.json(price);
    if (url.pathname === `/v1/customers/${customerId}`)
      return Response.json({ id: customerId, livemode: false, balance: 0, invoice_settings: {} });
    return handle(url, init);
  });
}

export async function checkoutInput(account: Account, settings: Env) {
  const current = await offer(account, settings);
  expect(current.action).toBe("confirm");
  return {
    confirmationToken: current.confirmationToken,
    offerVersion: current.offerVersion,
    termsAccepted: true,
    transferConsent: { version: current.transferConsent?.version, accepted: true },
  };
}

export async function activeContract(account: Account, id: string, paidThrough: number) {
  await db.batch([
    db
      .prepare("INSERT INTO payment_accounts VALUES (?,?,?,0)")
      .bind(account.id, account.ref, customerId),
    db
      .prepare(`INSERT INTO payment_subscriptions
      (subscription_id,account_id,stripe_customer_id,match_state,status,paid_through_ms,member_until_ms,updated_at_ms)
      VALUES (?,?,?,'matched','active',?,?,0)`)
      .bind(id, account.id, customerId, paidThrough, paidThrough + 86400000),
  ]);
}
