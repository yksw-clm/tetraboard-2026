import { expect, test, vi } from "vitest";
import { accountFixture } from "./accountFixtures";
import { paymentConfig } from "../src/adapters/payments/config";
import {
  maintainConfiguredPayments,
  maintainPayments,
} from "../src/adapters/payments/reconciliation";
import {
  adminAccount,
  completeEvent,
  db,
  env,
  paymentFixtures,
  postEvent,
  priceId,
  signedRequest,
  stripeAccountId,
  stripeHttp,
  stripeReconciliationHttp,
  subscriptionEvent,
  supporterPath,
  tableCount,
  webhookPath,
  webRequest,
} from "./paymentFixtures";

paymentFixtures({ recorded: false });

const setupPath = "/api/admin/payments/stripe-account";
const setupInput = { accountId: stripeAccountId, confirm: true };
type Admin = Awaited<ReturnType<typeof adminAccount>>;

function setup(
  admin: Admin,
  body: unknown = setupInput,
  headers = admin.headers,
  setupId = stripeAccountId,
) {
  return webRequest(
    setupPath,
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
    { ...admin.adminEnv, PAYMENT_ACCOUNT_SETUP_ID: setupId },
  ).response;
}

function stripeIdentity({ id = stripeAccountId, livemode = false } = {}) {
  return stripeHttp((url) => {
    if (url.pathname === "/v1/account") {
      expect(url.search).toBe("");
      return Response.json({ id });
    }
    expect(url.pathname).toBe(`/v1/prices/${priceId}`);
    return Response.json({ id: priceId, livemode });
  });
}

function unhandledEvent() {
  return subscriptionEvent("evt_initialization", "sub_initialization", "charge.refunded");
}

test("Stripe アカウント未記録なら受付と照合を止め、本人の資格は無効", async () => {
  const request = await postEvent(unhandledEvent());
  expect((await request.response).status).toBe(503);
  await request.settled();
  expect(await tableCount("payment_webhook_events")).toBe(0);

  const admin = await adminAccount();
  expect((await admin.reconcile()).status).toBe(409);
  expect(
    (
      await webRequest(
        "/api/admin/payments/subscriptions/missing",
        {
          method: "POST",
          headers: admin.headers,
          body: JSON.stringify({ subscriptionId: "sub_initialization", confirm: true }),
        },
        admin.adminEnv,
      ).response
    ).status,
  ).toBe(409);
  expect(
    await (
      await webRequest(supporterPath, {
        headers: { Cookie: admin.cookie },
      }).response
    ).json(),
  ).toMatchObject({ active: false });

  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  await maintainPayments(db, paymentConfig(env)!, Date.UTC(2026, 11, 3, 18));
  expect(log.mock.calls).toEqual([["Payment reconciliation", { uninitialized: 1 }]]);
  expect(await tableCount("payment_reconciliation_runs")).toBe(0);
  expect(await tableCount("payment_subscriptions")).toBe(0);
  expect(await tableCount("payment_accounts")).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
});

test("Stripe アカウントを記録し、有効化用 Secret を外して受付と照合を始められる", async () => {
  const admin = await adminAccount();
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const network = stripeIdentity();
  // Stripe のエンドポイントを作る前は署名用の秘密がまだありません。
  const bootstrap = { ...admin, adminEnv: { ...admin.adminEnv, STRIPE_WEBHOOK_SECRET: "" } };
  const response = await setup(bootstrap);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ recorded: true });
  expect(await db.prepare("SELECT * FROM payment_stripe_accounts").first()).toEqual({
    id: 1,
    account_id: stripeAccountId,
    livemode: 0,
    recorded_at_ms: expect.any(Number),
  });
  expect(network.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
    "/v1/account",
    `/v1/prices/${priceId}`,
  ]);
  expect((await setup(admin)).status).toBe(409);
  expect(network).toHaveBeenCalledTimes(2);
  await expectPaymentsPaused(admin);
  await completeEvent(unhandledEvent());
  expect(await tableCount("payment_webhook_events")).toBe(1);
  stripeReconciliationHttp((url) => {
    expect(url.pathname).toBe("/v1/subscriptions");
    return Response.json({ object: "list", data: [], has_more: false });
  });
  expect(await (await admin.reconcile()).json()).toMatchObject({
    nextCursor: { phase: "known", after: null },
    summary: { pending: 0 },
  });
  expect(JSON.stringify(log.mock.calls)).not.toContain(stripeAccountId);
});

async function expectPaymentsPaused(admin: Admin) {
  const settings = { ...admin.adminEnv, PAYMENT_ACCOUNT_SETUP_ID: stripeAccountId };
  const prepare = vi.fn(() => {
    throw new Error("Payment database must not be used");
  });
  const noDatabase = { ...settings, APP_DB: { prepare } as unknown as D1Database };
  const { body, signature } = await signedRequest(unhandledEvent());
  const webhook = webRequest(
    webhookPath,
    {
      method: "POST",
      body,
      headers: { "Stripe-Signature": signature },
    },
    noDatabase,
  );
  expect((await webhook.response).status).toBe(503);
  await webhook.settled();

  await maintainConfiguredPayments(noDatabase, paymentConfig(settings), Date.UTC(2026, 11, 3, 18));
  expect(vi.mocked(console.info).mock.calls).toEqual([
    ["Payment reconciliation", { setupInProgress: 1 }],
  ]);
  expect(prepare).not.toHaveBeenCalled();

  for (const path of ["reconcile", "pending", "subscriptions/missing"]) {
    expect(
      (
        await webRequest(
          `/api/admin/payments/${path}`,
          {
            method: "POST",
            headers: admin.headers,
          },
          settings,
        ).response
      ).status,
    ).toBe(409);
  }
  expect(await tableCount("payment_webhook_events")).toBe(0);
  expect(await tableCount("payment_reconciliation_runs")).toBe(0);
  expect(fetch).toHaveBeenCalledTimes(2);
}

test.each([{ id: "acct_different" }, { livemode: true }])(
  "Stripe の ID や価格のモードが食い違うと初期化を拒む %j",
  async (stripe) => {
    const admin = await adminAccount();
    stripeIdentity(stripe);
    expect((await setup(admin)).status).toBe(409);
    expect(await tableCount("payment_stripe_accounts")).toBe(0);
  },
);

test.each([
  "INSERT INTO payment_subscriptions (subscription_id, updated_at_ms) VALUES ('sub_restored', 1)",
  "INSERT INTO payment_accounts (account_id, correlator, created_at_ms) VALUES ('restored', 'fixture', 1)",
  "INSERT INTO payment_webhook_events (event_id, event_type, received_at_ms) VALUES ('evt_restored', 'fixture', 1)",
  "UPDATE oauth_write_boundary SET phase='restoring', database_id='restored_fixture' WHERE id=1",
])("既存データのある D1 と復元作業中は初期化を拒む %#", async (sql) => {
  const admin = await adminAccount();
  await db.prepare(sql).run();
  expect((await setup(admin)).status).toBe(409);
  expect(fetch).not.toHaveBeenCalled();
  expect(await tableCount("payment_stripe_accounts")).toBe(0);
  if (sql.startsWith("UPDATE "))
    await db.prepare("UPDATE oauth_write_boundary SET phase='open' WHERE id=1").run();
});

test("明示の確認、同一 Origin、Google 管理者セッションがない初期化を拒む", async () => {
  const admin = await adminAccount();
  const other = await accountFixture(true, undefined, db);
  expect((await setup(admin, { accountId: stripeAccountId })).status).toBe(400);
  expect((await setup(admin, setupInput, other.headers)).status).toBe(403);
  expect(
    (await setup(admin, setupInput, { ...admin.headers, Origin: "https://example.test" })).status,
  ).toBe(403);
  await db
    .prepare("UPDATE session SET loginProvider='discord' WHERE token=?")
    .bind(admin.token)
    .run();
  expect((await setup(admin)).status).toBe(403);
  expect(await tableCount("payment_stripe_accounts")).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
});

test("同時に初期化しても、D1 の記録は1回の要求だけで作る", async () => {
  const admin = await adminAccount();
  stripeIdentity();
  const attempts = await Promise.all([setup(admin), setup(admin)]);
  expect(attempts.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(await tableCount("payment_stripe_accounts")).toBe(1);
});

test("復元中も OAuth 再開後も、有効化用 Secret がなければ記録できない", async () => {
  const admin = await adminAccount();
  stripeIdentity();
  await db
    .prepare(
      "UPDATE oauth_write_boundary SET phase='restoring', database_id='restored_setup_fixture' WHERE id=1",
    )
    .run();
  try {
    expect((await setup(admin, setupInput, admin.headers, "")).status).toBe(409);
  } finally {
    await db.prepare("UPDATE oauth_write_boundary SET phase='open' WHERE id=1").run();
  }
  expect((await setup(admin, setupInput, admin.headers, "")).status).toBe(409);
  expect(await tableCount("payment_stripe_accounts")).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
});

test("有効化用 Secret と入力 ID が違えば Stripe を呼ばずに拒む", async () => {
  const admin = await adminAccount();
  stripeIdentity();
  expect((await setup(admin, setupInput, admin.headers, "acct_other")).status).toBe(409);
  expect(await tableCount("payment_stripe_accounts")).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
});
