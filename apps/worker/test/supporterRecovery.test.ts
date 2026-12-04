import { expect, test } from "vitest";
import { captureSupporterDeletion } from "../src/adapters/payments/supporterHandoff";
import { connectSupporter } from "../src/adapters/payments/supporterAccess";
import {
  maintainSupporterOperations,
  reconcileSupporterRecovery,
} from "../src/adapters/payments/supporterRecovery";
import { completeEvent, db, list, markDeleted, priceId } from "./paymentFixtures";
import {
  checkoutInput,
  checkoutSession,
  fixtureEnv,
  post,
  registered,
  stripeOperationFixture,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";

supporterOperationFixtures();

test("送信許可の後で退会した場合は、Session の取得障害中も後着 ID を停止台帳へ引き渡す", async () => {
  const account = await registered();
  const settings = fixtureEnv(account);
  const input = await checkoutInput(account, settings);
  const sending = Promise.withResolvers<void>();
  const outcome = Promise.withResolvers<Response>();
  let creates = 0;
  stripeOperationFixture((url, init) => {
    if (url.pathname === "/v1/checkout/sessions" && init?.method === "POST") {
      creates++;
      sending.resolve();
      return outcome.promise;
    }
    throw new Error("Checkout retrieve unavailable");
  });
  const posted = post(account, "checkout", input, settings);
  await sending.promise;
  await markDeleted(account.id);
  await db.batch(
    captureSupporterDeletion(
      db,
      { accountId: account.id, batchReceipt: `receipt-${account.id}` },
      Date.now(),
    ),
  );
  await db
    .prepare("UPDATE payment_deletion_handoff SET completed_gen=requested_gen WHERE account_id=?")
    .bind(account.id)
    .run();
  outcome.resolve(Response.json({ id: checkoutSession }));
  expect((await posted).status).not.toBe(200);
  expect((await post(account, "checkout", input, settings)).status).not.toBe(200);
  expect(creates).toBe(1);
  expect(
    await db
      .prepare("SELECT external_id FROM payment_operation_dispatches WHERE kind='checkout'")
      .first(),
  ).toEqual({ external_id: checkoutSession });
  expect(
    await db
      .prepare(
        "SELECT requested_gen,completed_gen FROM payment_deletion_handoff WHERE account_id=?",
      )
      .bind(account.id)
      .first(),
  ).toEqual({ requested_gen: 2, completed_gen: 1 });
});

test("結果未取得は全 status から探し、空の一覧と送信期限切れでも新しい申込を作らない", async () => {
  const account = await registered();
  const settings = fixtureEnv(account);
  const input = await checkoutInput(account, settings);
  let creates = 0;
  let scanPages = 0;
  let found = false;
  let session: Record<string, unknown> = {};
  stripeOperationFixture((url, init) => {
    if (url.pathname === "/v1/checkout/sessions" && init?.method === "POST") {
      creates++;
      const body = new URLSearchParams(String(init.body));
      session = {
        id: checkoutSession,

        consent: null,
        customer: null,
        subscription: null,
        status: "expired",
        livemode: false,
        mode: "subscription",
        client_reference_id: account.ref,
        expires_at: Number(body.get("expires_at")),
        metadata: { tb_attempt: body.get("metadata[tb_attempt]") },
      };
      throw new Error("Response unavailable");
    }
    if (url.pathname === "/v1/checkout/sessions") {
      expect(url.searchParams.has("status")).toBe(false);
      if (!url.searchParams.has("starting_after")) {
        scanPages++;
        return Response.json(
          list(
            [{ id: "cs_test_other", livemode: false, metadata: null, client_reference_id: null }],
            true,
          ),
        );
      }
      scanPages++;
      return Response.json(list(found ? [session] : []));
    }
    if (url.pathname.endsWith("/line_items"))
      return Response.json(list([{ id: "li_fixture", price: { id: priceId }, quantity: 1 }]));
    if (url.pathname.endsWith(checkoutSession)) return Response.json(session);
    throw new Error("Unexpected Stripe call");
  });
  expect((await post(account, "checkout", input, settings)).status).toBe(202);
  await db.prepare("UPDATE payment_checkout_attempts SET send_before_ms=0,lease_until_ms=0").run();
  for (let i = 0; i < 2; i++) {
    await db.prepare("UPDATE payment_checkout_attempts SET next_attempt_at_ms=0").run();
    await maintainSupporterOperations(settings);
  }
  expect(scanPages).toBe(2);
  expect(
    await db.prepare("SELECT holds_slot,state FROM payment_checkout_attempts").first(),
  ).toEqual({ holds_slot: 1, state: "unknown" });
  expect((await post(account, "checkout", input, settings)).status).toBe(202);
  found = true;
  for (let i = 0; i < 3; i++) {
    await db.prepare("UPDATE payment_checkout_attempts SET next_attempt_at_ms=0").run();
    await maintainSupporterOperations(settings);
  }
  expect(creates).toBe(1);
  expect(
    await db.prepare("SELECT holds_slot,state FROM payment_checkout_attempts").first(),
  ).toEqual({ holds_slot: 0, state: "expired" });
  expect((await post(account, "checkout", input, settings)).status).toBe(409);
  const event = {
    id: "evt_expired_late",
    type: "checkout.session.expired",
    livemode: false,
    data: { object: { id: checkoutSession } },
  };
  await completeEvent(event);
  const observed = await db.prepare("SELECT requested_gen FROM payment_checkout_sessions").first();
  await completeEvent(event);
  expect(await db.prepare("SELECT requested_gen FROM payment_checkout_sessions").first()).toEqual(
    observed,
  );
  expect(
    await db
      .prepare(
        "SELECT checkout_session_id,processed_at_ms FROM payment_webhook_events WHERE event_id=?",
      )
      .bind(event.id)
      .first(),
  ).toEqual({ checkout_session_id: checkoutSession, processed_at_ms: expect.any(Number) });
});

test("復元時は同じ DB の復元中だけ旧 open を失効し、承認記録を新しく作らない", async () => {
  const account = await registered();
  const settings = fixtureEnv(account);
  const id = "cs_test_recovered";
  let status: "open" | "expired" = "open";
  let expirations = 0;
  let unavailable = true;
  let sessionIncomplete = true;
  stripeOperationFixture((url, init) => {
    const session = {
      id,
      status,
      consent: null,
      customer: null,
      subscription: null,
      payment_method_types: ["card"],
      currency: "jpy",
      amount_total: 480,
      mode: "subscription",
      livemode: false,
      client_reference_id: account.ref,
      metadata: {},
      expires_at: Math.floor(Date.now() / 1000) + 5000,
    };
    if (url.pathname === "/v1/checkout/sessions") {
      expect(url.searchParams.has("status")).toBe(false);
      if (unavailable) return Response.json(list([]), { status: 503 });
      return Response.json(list([session]));
    }
    if (url.pathname.endsWith("/line_items"))
      return Response.json(list([{ id: "li_fixture", price: { id: priceId }, quantity: 1 }]));
    if (url.pathname.endsWith("/expire") && init?.method === "POST") {
      expirations++;
      status = "expired";
      return Response.json({ ...session, status });
    }
    if (url.pathname.endsWith(id))
      return Response.json(sessionIncomplete ? { id, livemode: false } : session);
    throw new Error("Unexpected Stripe call");
  });
  const connection = await connectSupporter(settings);
  expect(connection).not.toBeNull();
  expect(
    await reconcileSupporterRecovery(connection!, { start: true, expireOpen: true }),
  ).toBeNull();
  await db
    .prepare(
      "UPDATE oauth_write_boundary SET phase='restoring',database_id='different',opened_at_ms=NULL WHERE id=1",
    )
    .run();
  expect(
    await reconcileSupporterRecovery(connection!, { start: true, expireOpen: true }),
  ).toBeNull();
  await db
    .prepare("UPDATE oauth_write_boundary SET database_id=? WHERE id=1")
    .bind(settings.OAUTH_WRITE_DB_ID)
    .run();
  await expect(
    reconcileSupporterRecovery(connection!, { start: true, expireOpen: true }),
  ).rejects.toThrow();
  expect(await db.prepare("SELECT phase,cursor FROM payment_checkout_recovery").first()).toEqual({
    phase: "stripe",
    cursor: null,
  });
  expect(expirations).toBe(0);
  unavailable = false;
  expect(
    await reconcileSupporterRecovery(connection!, { start: true, expireOpen: true }),
  ).toMatchObject({ phase: "known" });
  await expect(reconcileSupporterRecovery(connection!, {})).rejects.toThrow();
  expect(await db.prepare("SELECT phase,cursor FROM payment_checkout_recovery").first()).toEqual({
    phase: "known",
    cursor: null,
  });
  expect(expirations).toBe(0);
  sessionIncomplete = false;
  expect(await reconcileSupporterRecovery(connection!, {})).toMatchObject({ phase: "known" });
  expect(await reconcileSupporterRecovery(connection!, {})).toMatchObject({
    phase: "done",
    summary: { review: 1, open: 0 },
  });
  expect(expirations).toBe(1);
  expect(
    await db.prepare("SELECT count(*) AS total FROM payment_checkout_attempts").first(),
  ).toEqual({ total: 0 });
  await db.prepare("UPDATE oauth_write_boundary SET phase='open',opened_at_ms=0 WHERE id=1").run();
});
