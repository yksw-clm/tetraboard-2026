import { hourMs, startSubscriptionProgress } from "@tetraboard/context-payments";
import { expect, test, vi } from "vitest";
import * as monthlyKpi from "../src/kpi/monthly";
import worker from "../src/worker";
import {
  db,
  env,
  invoice,
  line,
  list,
  paymentAccount,
  paymentFixtures,
  priceId,
  signedRequest,
  stripeAccountId,
  stripeHttp,
  stripeRequestPaths,
  subscription,
  subscriptionEvent,
  subscriptionRow,
  supporterPath,
  webhookPath,
  webRequest,
} from "./paymentFixtures";

paymentFixtures();
const now = Date.UTC(2026, 11, 3, 18);
const expired = "sub_binding_expired";
const retry = "sub_binding_retry";
const paidThrough = now + 48 * hourMs;
const alternateSandbox = {
  ...env,
  STRIPE_SECRET_KEY: "rk_test_other_fixture",
  STRIPE_PRICE_ID: "price_other_sandbox",
};

function wrongSandbox(url: URL) {
  if (url.pathname === "/v1/account") return Response.json({ id: "acct_other" });
  if (url.pathname === `/v1/prices/${alternateSandbox.STRIPE_PRICE_ID}`)
    return Response.json({ id: alternateSandbox.STRIPE_PRICE_ID, livemode: false });
  return Response.json(
    { error: { type: "invalid_request_error", code: "resource_missing" } },
    { status: 404 },
  );
}

function availableStripe(ref: string, accountFailure?: 401 | 403 | 503 | "network") {
  return stripeHttp((url) => {
    if (url.pathname === "/v1/account") {
      if (accountFailure === "network") throw new Error("private connection details");
      if (accountFailure)
        return Response.json(
          { error: { type: "api_error", message: "private connection details" } },
          { status: accountFailure },
        );
      return Response.json({ id: stripeAccountId });
    }
    if (url.pathname === `/v1/prices/${priceId}`)
      return Response.json({ id: priceId, livemode: false });
    if (url.pathname === "/v1/checkout/sessions" && url.searchParams.has("subscription"))
      return Response.json(list([]));
    if (url.pathname === "/v1/invoices") {
      const id = url.searchParams.get("subscription")!;
      return Response.json(
        list([invoice("in_binding", [line(id, now / 1000, paidThrough / 1000)])]),
      );
    }
    const id = url.pathname.split("/").at(-1)!;
    expect([expired, retry]).toContain(id);
    return Response.json(subscription(id, ref));
  });
}

async function prepareDuePayments() {
  const account = await paymentAccount();
  await db
    .prepare(`INSERT INTO payment_subscriptions
    (subscription_id,account_id,match_state,status,member_until_ms,paid_through_ms,requested_gen,reconciled_gen,
      attempts,next_attempt_at_ms,last_error,reconciled_at_ms,updated_at_ms,reconciliation_progress)
    VALUES (?1,?3,'matched','active',?4,?4,1,1,0,NULL,NULL,?5,?5,NULL),
      (?2,?3,'matched','active',?6,?6,2,1,2,?4,'other',?5,?5,?7)`)
    .bind(
      expired,
      retry,
      account.id,
      now - 1,
      now - hourMs,
      now + hourMs,
      JSON.stringify(startSubscriptionProgress(null, 1)),
    )
    .run();
  await db
    .prepare(`INSERT INTO payment_reconciliation_runs
    (name,phase,cursor,started_at_ms,updated_at_ms)
    VALUES ('daily','known','sub_previous',?1,?1)`)
    .bind(now - hourMs)
    .run();
  return account;
}

async function paymentState() {
  const [contracts, runs] = await db.batch([
    db.prepare("SELECT * FROM payment_subscriptions ORDER BY subscription_id"),
    db.prepare("SELECT * FROM payment_reconciliation_runs"),
  ]);
  return { contracts: contracts.results, runs: runs.results };
}

function cron(bindings = env, scheduledTime = now) {
  return worker.scheduled({ scheduledTime } as ScheduledController, bindings);
}

function fixtureClockAndLog() {
  vi.spyOn(monthlyKpi, "savePreviousMonthKpi").mockResolvedValue();
  vi.spyOn(Date, "now").mockReturnValue(now);
  return vi.spyOn(console, "info").mockImplementation(() => {});
}

test.each(["mismatch", 401, 403, 503, "network"] as const)(
  "定期処理は Stripe の接続先確認が %s のとき決済状態を更新しない",
  async (failure) => {
    const log = fixtureClockAndLog();
    const account = await prepareDuePayments();
    const before = await paymentState();
    const bindings = failure === "mismatch" ? alternateSandbox : env;
    if (failure === "mismatch") stripeHttp(wrongSandbox);
    else availableStripe(account.ref, failure);

    await expect(cron(bindings)).rejects.toThrow(
      /^Scheduled maintenance failed: payment-reconcile$/,
    );
    expect(await paymentState()).toEqual(before);
    expect(stripeRequestPaths()).toEqual([`/v1/prices/${bindings.STRIPE_PRICE_ID}`, "/v1/account"]);
    expect(log).toHaveBeenCalledWith(
      "Payment reconciliation",
      failure === "mismatch" ? { bindingMismatch: 1 } : { bindingUnavailable: 1 },
    );
    expect(JSON.stringify(log.mock.calls)).not.toMatch(
      /acct_other|rk_test|private connection details/,
    );
  },
);

test("接続先を戻すと期限到達と再試行を処理し、同じ確認で定期全件照合も終える", async () => {
  fixtureClockAndLog();
  const account = await prepareDuePayments();
  stripeHttp(wrongSandbox);
  await expect(cron(alternateSandbox)).rejects.toThrow(
    /^Scheduled maintenance failed: payment-reconcile$/,
  );

  availableStripe(account.ref).mockClear();
  await cron();
  expect(stripeRequestPaths()).toEqual([
    `/v1/prices/${priceId}`,
    "/v1/account",
    `/v1/subscriptions/${retry}`,
    "/v1/checkout/sessions",
    "/v1/invoices",
    `/v1/subscriptions/${expired}`,
    "/v1/checkout/sessions",
    "/v1/invoices",
  ]);
  for (const id of [expired, retry]) {
    expect(await subscriptionRow(id)).toMatchObject({
      requested_gen: 2,
      reconciled_gen: 2,
      status: "active",
      paid_through_ms: paidThrough,
      member_until_ms: paidThrough + 24 * hourMs,
      attempts: 0,
      next_attempt_at_ms: null,
      last_error: null,
      reconciliation_progress: null,
    });
  }
  expect((await paymentState()).runs).toEqual([
    expect.objectContaining({ started_at_ms: now - hourMs, completed_at_ms: now }),
  ]);
  const result = await webRequest(supporterPath, { headers: { Cookie: account.cookie } }).response;
  expect(await result.json()).toMatchObject({
    active: true,
    until: new Date(paidThrough + 24 * hourMs).toISOString(),
  });
});

test.each(["mismatch", "unavailable"] as const)(
  "Webhook は接続先確認が %s でも署名済みの受付を返し、定期処理で後から照合する",
  async (failure) => {
    const log = fixtureClockAndLog();
    const account = await prepareDuePayments();
    const before = await subscriptionRow(expired);
    const bindings = failure === "mismatch" ? alternateSandbox : env;
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    stripeHttp(async (url) => {
      if (url.pathname === "/v1/account") {
        entered.resolve();
        await release.promise;
        if (failure === "unavailable") throw new Error("private connection details");
      }
      if (url.pathname === `/v1/prices/${bindings.STRIPE_PRICE_ID}`)
        return Response.json({ id: bindings.STRIPE_PRICE_ID, livemode: false });
      return wrongSandbox(url);
    });
    const receipt = () =>
      db
        .prepare(
          "SELECT subscription_id, processed_at_ms FROM payment_webhook_events WHERE event_id='evt_binding'",
        )
        .first();
    const { body, signature } = await signedRequest(subscriptionEvent("evt_binding", expired));
    const hook = webRequest(
      webhookPath,
      {
        method: "POST",
        body,
        headers: { "Stripe-Signature": signature },
      },
      bindings,
    );
    try {
      expect((await hook.response).status).toBe(200);
      await entered.promise;
      expect(await receipt()).toMatchObject({ subscription_id: expired, processed_at_ms: null });
    } finally {
      release.resolve();
      await hook.settled();
    }
    expect(await subscriptionRow(expired)).toEqual({
      ...before,
      requested_gen: 2,
      updated_at_ms: now,
    });
    expect(stripeRequestPaths()).toEqual([`/v1/prices/${bindings.STRIPE_PRICE_ID}`, "/v1/account"]);
    expect(log).toHaveBeenCalledWith(
      "Payment webhook reconciliation",
      failure === "mismatch" ? { bindingMismatch: 1 } : { bindingUnavailable: 1 },
    );

    availableStripe(account.ref).mockClear();
    await cron();
    expect(await subscriptionRow(expired)).toMatchObject({
      requested_gen: 2,
      reconciled_gen: 2,
      member_until_ms: paidThrough + 24 * hourMs,
      attempts: 0,
    });
    expect(await receipt()).toMatchObject({ processed_at_ms: now });
  },
);
