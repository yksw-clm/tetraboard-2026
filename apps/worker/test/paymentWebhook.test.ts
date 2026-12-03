import { expect, test, vi } from "vitest";
import {
  completeEvent,
  customerId,
  db,
  env,
  installStripe,
  paymentAccount,
  paymentFixtures,
  postEvent,
  signedRequest,
  stripeReconciliationHttp,
  subscription,
  subscriptionEvent,
  subscriptionRow,
  tableCount,
  webhookPath,
  webRequest,
} from "./paymentFixtures";

paymentFixtures();

test("署名は生本文、署名用の秘密、5分以内の時刻、v1を検証する", async () => {
  const event = subscriptionEvent("evt_signature", "sub_signature", "charge.refunded");
  const { body, signature } = await signedRequest(event);
  const wrongKey = await signedRequest(event, { secret: "whsec_other_fixture" });
  const tooOld = await signedRequest(event, { timestamp: Math.floor(Date.now() / 1000) - 301 });
  for (const input of [
    { body: body.replace("incomplete", "Incomplete"), signature },
    wrongKey,
    tooOld,
    { body, signature: signature.replace("v1=", "v0=") },
    { body, signature: "" },
  ]) {
    const result = await webRequest(webhookPath, {
      method: "POST",
      body: input.body,
      headers: { "Stripe-Signature": input.signature },
    }).response;
    expect(result.status).toBe(400);
  }
  expect(await tableCount("payment_webhook_events")).toBe(0);
  expect(await tableCount("payment_subscriptions")).toBe(0);

  await completeEvent(event);
  expect(await db.prepare("SELECT * FROM payment_webhook_events").first()).toMatchObject({
    event_id: event.id,
    event_type: event.type,
    subscription_id: null,
    processed_at_ms: expect.any(Number),
  });
  expect(await tableCount("payment_subscriptions")).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
});

test("設定と鍵のモードはD1より先に確認し、署名済みのイベントもモード不一致を拒否する", async () => {
  const event = subscriptionEvent("evt_mode", "sub_mode", "charge.refunded");
  const noDb = new Proxy(db, {
    get() {
      throw new Error("D1 must be untouched");
    },
  });
  for (const settings of [
    { STRIPE_PRICE_ID: "" },
    { STRIPE_SECRET_KEY: "" },
    { STRIPE_WEBHOOK_SECRET: "" },
    { PAYMENT_CORRELATION_SECRET: "" },
    { STRIPE_SECRET_KEY: "sk_live_wrong_environment" },
    { STRIPE_SECRET_KEY: "rk_live_wrong_environment" },
    {
      APP_ORIGIN: "https://tetraboard.net" as const,
      STRIPE_SECRET_KEY: "rk_test_wrong_environment",
    },
  ]) {
    const response = await webRequest(
      webhookPath,
      { method: "POST" },
      { ...env, ...settings, APP_DB: noDb },
    ).response;
    expect(response.status).toBe(404);
  }
  const live = {
    ...env,
    APP_ORIGIN: "https://tetraboard.net" as const,
    STRIPE_SECRET_KEY: "rk_live_fixture",
  };
  for (const { bindings, livemode } of [
    { bindings: env, livemode: true },
    { bindings: live, livemode: false },
  ]) {
    const { body, signature } = await signedRequest({ ...event, livemode });
    expect(
      (
        await webRequest(
          webhookPath,
          {
            method: "POST",
            body,
            headers: { "Stripe-Signature": signature },
          },
          { ...bindings, APP_DB: noDb },
        ).response
      ).status,
    ).toBe(400);
  }
  expect(await tableCount("payment_webhook_events")).toBe(0);
  expect(await tableCount("payment_subscriptions")).toBe(0);

  await db.prepare("UPDATE payment_stripe_accounts SET livemode=1").run();
  const { body, signature } = await signedRequest({ ...event, livemode: true });
  expect(
    (
      await webRequest(
        webhookPath,
        {
          method: "POST",
          body,
          headers: { "Stripe-Signature": signature },
        },
        live,
      ).response
    ).status,
  ).toBe(200);
  expect(await tableCount("payment_webhook_events")).toBe(1);
});

test.each([false, true])("再送で受付世代を一度だけ進める（並行 %s）", async (parallel) => {
  const account = await paymentAccount();
  const id = "sub_duplicate";
  const event = subscriptionEvent("evt_duplicate", id);
  const network = installStripe({ [id]: subscription(id, account.ref) }, {});
  if (parallel) {
    const { body, signature } = await signedRequest(event);
    const input = { method: "POST", body, headers: { "Stripe-Signature": signature } };
    const first = webRequest(webhookPath, input);
    const second = webRequest(webhookPath, input);
    const responses = await Promise.all([first.response, second.response]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    await Promise.all([first.settled(), second.settled()]);
  } else {
    await completeEvent(event);
    await completeEvent(event);
  }
  expect(network).toHaveBeenCalledTimes(4);
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 1,
    reconciled_gen: 1,
    match_state: "matched",
  });
  expect(await tableCount("payment_webhook_events")).toBe(1);
  expect(
    await db.prepare("SELECT processed_at_ms FROM payment_webhook_events").first(),
  ).toMatchObject({
    processed_at_ms: expect.any(Number),
  });
});

test("D1 batchの後半が失敗すると受付をロールバックして500を返す", async () => {
  const id = "sub_batch_error";
  await db.exec(
    "CREATE TRIGGER payment_batch_failure BEFORE INSERT ON payment_subscriptions BEGIN SELECT RAISE(ABORT, 'fixture payload'); END;",
  );
  try {
    expect(
      (await (await postEvent(subscriptionEvent("evt_batch_error", id))).response).status,
    ).toBe(500);
    expect(await tableCount("payment_webhook_events")).toBe(0);
    expect(await subscriptionRow(id)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await db.exec("DROP TRIGGER payment_batch_failure");
  }
});

test("照合失敗は200の受付を維持し、ログは固定の種別と件数だけ", async () => {
  const account = await paymentAccount();
  const logs = ["info", "warn", "error", "log"].map((level) =>
    vi.spyOn(console, level as "info" | "warn" | "error" | "log").mockImplementation(() => {}),
  );
  stripeReconciliationHttp(() =>
    Response.json(
      {
        error: {
          type: "api_error",
          message: [
            account.ref,
            customerId,
            "person@example.test",
            env.STRIPE_SECRET_KEY,
            env.STRIPE_WEBHOOK_SECRET,
            env.PAYMENT_CORRELATION_SECRET,
          ].join(" "),
        },
      },
      { status: 500 },
    ),
  );
  await completeEvent(subscriptionEvent("evt_no_log_leak", "sub_no_log_leak"));
  expect(await subscriptionRow("sub_no_log_leak")).toMatchObject({
    requested_gen: 1,
    reconciled_gen: 0,
    attempts: 1,
  });
  expect(logs.flatMap((log) => log.mock.calls)).toEqual([
    ["Payment webhook reconciliation", { failed: 1 }],
  ]);
});

test("Webhook のサイズは Content-Length と実際のストリームで制限し、D1 に触れない", async () => {
  const limit = 1024 * 1024;
  const noDb = new Proxy(db, {
    get() {
      throw new Error("D1 must be untouched");
    },
  });
  const pull = vi.fn();
  const declared = await webRequest(
    webhookPath,
    {
      method: "POST",
      headers: { "Content-Length": String(limit + 1) },
      body: new ReadableStream({ pull }, { highWaterMark: 0 }),
    },
    { ...env, APP_DB: noDb },
  ).response;
  expect(declared.status).toBe(413);
  expect(pull).not.toHaveBeenCalled();

  const cancel = vi.fn();
  const chunk = new Uint8Array(limit / 2 + 1);
  const streamed = await webRequest(
    webhookPath,
    {
      method: "POST",
      body: new ReadableStream({ pull: (controller) => controller.enqueue(chunk), cancel }),
    },
    { ...env, APP_DB: noDb },
  ).response;
  expect(streamed.status).toBe(413);
  expect(cancel).toHaveBeenCalledOnce();
  expect(await tableCount("payment_webhook_events")).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
});

test("マルチバイト文字を含む1 MiBちょうどのWebhookを元のバイト列で検証する", async () => {
  const event = subscriptionEvent("evt_limit_bytes", "sub_limit", "charge.refunded");
  const data = { object: { id: "領収書", padding: "" } };
  const size = new TextEncoder().encode(JSON.stringify({ ...event, data })).byteLength;
  data.object.padding = "a".repeat(1024 * 1024 - size);
  const { body, signature } = await signedRequest({ ...event, data });
  expect(new TextEncoder().encode(body).byteLength).toBe(1024 * 1024);
  const response = await webRequest(webhookPath, {
    method: "POST",
    body,
    headers: { "Stripe-Signature": signature },
  }).response;
  expect(response.status).toBe(200);
  expect(await tableCount("payment_webhook_events")).toBe(1);
});
