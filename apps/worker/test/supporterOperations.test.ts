import type { SupporterManagement } from "@tetraboard/protocol";
import { expect, test } from "vitest";
import { captureSupporterDeletion } from "../src/adapters/payments/supporterHandoff";
import {
  completeEvent,
  customerId,
  db,
  env,
  invoice,
  line,
  list,
  markDeleted,
  priceId,
  stripeAccountId,
  subscription,
  supporterPath,
  webRequest,
} from "./paymentFixtures";

import {
  activeContract,
  checkoutInput,
  checkoutSession,
  fixtureEnv,
  management,
  offer,
  post,
  registered,
  stripeOperationFixture,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";

supporterOperationFixtures();

test.each([
  ["sandbox-2026-12-03-v1", "TetraBoard サポーター", false],
  ["sandbox-2026-12-06-v2", "TetraBoard サポーター", true],
  ["sandbox-2026-12-06-v3", "TetraBoard プレミアムサポーター", true],
] as const)(
  "%s の Checkout は明示確認・本人・同一 Origin と版を検査し、同じ Session を返す",
  async (version, service, hasBadge) => {
    const account = await registered();
    const other = await registered();
    const settings = { ...fixtureEnv(account), SUPPORTER_CHECKOUT_OFFER_VERSION: version };
    let creates = 0;
    let session: Record<string, unknown> = {};
    stripeOperationFixture((url, init) => {
      if (url.pathname === "/v1/checkout/sessions" && init?.method === "POST") {
        creates++;
        const body = new URLSearchParams(String(init.body));
        expect(body.get("client_reference_id")).toBe(account.ref);
        expect(body.get("allowed_payment_method_types[0]")).toBe("card");
        expect(body.get("line_items[0][price]")).toBe(priceId);
        expect(body.get("line_items[0][quantity]")).toBe("1");
        expect(body.get("consent_collection[terms_of_service]")).toBe("required");
        expect(body.get("success_url")).toBe(`${env.APP_ORIGIN}/account?supporter=return`);
        expect(body.get("subscription_data[metadata][tb_offer_version]")).toBe(version);
        const checkoutText = body.get("custom_text[submit][message]");
        expect(checkoutText).toContain(`${service}1契約、月額480円（12か月で5,760円）`);
        expect(checkoutText?.includes("サポーターバッジと連続月数")).toBe(hasBadge);
        session = {
          id: checkoutSession,

          consent: null,
          customer: null,
          subscription: null,
          status: "open",
          livemode: false,
          mode: "subscription",
          currency: "jpy",
          payment_method_types: ["card"],
          amount_total: 480,
          client_reference_id: account.ref,
          expires_at: Number(body.get("expires_at")),
          metadata: { tb_attempt: body.get("metadata[tb_attempt]") },
          url: "https://checkout.stripe.com/c/pay/fixture",
        };
        return Response.json(session);
      }
      if (url.pathname.endsWith("/line_items"))
        return Response.json(list([{ id: "li_fixture", price: { id: priceId }, quantity: 1 }]));
      if (url.pathname.endsWith(checkoutSession)) return Response.json(session);
      throw new Error("Unexpected Stripe call");
    });
    expect((await offer(account)).sale).toBe("closed");
    await completeEvent({
      id: "evt_unrelated",
      livemode: false,
      type: "customer.subscription.created",
      data: { object: { id: "sub_unrelated" } },
    });
    const input = await checkoutInput(account, settings);
    const { viewerRef } = await offer(account, settings);
    expect(viewerRef).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect((await post(account, "checkout", input, settings, "https://other.example")).status).toBe(
      403,
    );
    expect((await post(other, "checkout", input, fixtureEnv(other))).status).toBe(409);
    expect(
      (await post(account, "checkout", { ...input, transferConsent: undefined }, settings)).status,
    ).toBe(409);
    expect(
      (await post(account, "checkout", { ...input, offerVersion: "old" }, settings)).status,
    ).toBe(409);
    if (version === "sandbox-2026-12-06-v3") {
      const previous = await checkoutInput(account, {
        ...settings,
        SUPPORTER_CHECKOUT_OFFER_VERSION: "sandbox-2026-12-06-v2",
      });
      expect((await post(account, "checkout", previous, settings)).status).toBe(409);
      expect(
        (await post(account, "checkout", { ...previous, offerVersion: version }, settings)).status,
      ).toBe(409);
    }
    expect(creates).toBe(0);
    const first = await post(account, "checkout", input, settings);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      url: "https://checkout.stripe.com/c/pay/fixture",
      viewerRef,
    });
    expect(
      await db
        .prepare(
          "SELECT offer_version,transfer_version FROM payment_checkout_attempts WHERE account_id=?",
        )
        .bind(account.id)
        .first(),
    ).toEqual({
      offer_version: version,
      transfer_version: "sandbox-stripe-2026-12-03-v1",
    });
    expect((await post(account, "checkout", input, settings)).status).toBe(200);
    expect(creates).toBe(1);
    await db
      .prepare(`INSERT INTO payment_subscriptions(subscription_id,account_id,match_state,status,updated_at_ms)
    VALUES ('sub_discovered',?,'matched','active',0)`)
      .bind(account.id)
      .run();
    const processing = await post(account, "checkout", input, settings);
    expect(processing.status).toBe(202);
    expect(processing.headers.get("Retry-After")).toBe("10");
    expect(await processing.json()).toEqual({ code: "processing", viewerRef });
    expect(creates).toBe(1);
  },
);

test.each([priceId, "price_older_fixture"])(
  "受付と Stripe の反映を分け、旧価格でも継続できる %s",
  async (purchasedPrice) => {
    const account = await registered();
    const session = await webRequest("/api/account/session", { headers: account.headers }).response;
    const viewerRef = session.headers.get("X-Supporter-Viewer-Ref");
    expect(viewerRef).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const id = "sub_cancel_fixture";
    const periodStart = Math.floor(Date.now() / 1000);
    const through = (periodStart + 10000) * 1000;
    await activeContract(account, id, through);
    if (purchasedPrice !== priceId)
      await db
        .prepare(`INSERT INTO payment_checkout_sessions
      (session_id,account_id,stripe_account_id,livemode,subscription_id,price_id,status,verified,requested_gen,reconciled_gen)
      VALUES ('cs_test_old_price',?,?,0,?,?,'complete',1,1,1)`)
        .bind(account.id, stripeAccountId, id, purchasedPrice)
        .run();
    let reachable = true;
    let reflected = false;
    let updates = 0;
    let lostResponse = true;
    let renewal: ReturnType<typeof invoice> | undefined;
    stripeOperationFixture((url, init) => {
      const remote = {
        ...subscription(id, account.ref, purchasedPrice),
        livemode: false,
        cancel_at_period_end: reflected,
        collection_method: "charge_automatically",
        default_source: null,
        default_payment_method: null,
      };
      const [item] = remote.items.data;
      remote.items.data = [{ ...item, quantity: 1 } as typeof item];
      if (url.pathname === "/v1/subscriptions") return Response.json(list([remote]));
      if (url.pathname === `/v1/subscriptions/${id}`) {
        if (!reachable) throw new Error("Network unavailable");
        if (init?.method === "POST") {
          updates++;
          expect(new URLSearchParams(String(init.body)).get("cancel_at_period_end")).toBe("true");
          reflected = true;
          if (lostResponse) throw new Error("Response lost");
        }
        return Response.json(remote);
      }
      if (url.pathname === "/v1/checkout/sessions" && url.searchParams.has("subscription"))
        return Response.json(list([]));
      if (url.pathname === "/v1/invoices") return Response.json(list(renewal ? [renewal] : []));
      throw new Error("Unexpected Stripe call");
    });

    const initial = await management(account);
    expect(initial).toMatchObject({
      viewerRef,
      state: "ready",
      acceptedAt: null,
      paidThrough: new Date(through).toISOString(),
    });
    expect(updates).toBe(0);
    reachable = false;
    const accepted = await post(account, "cancel", {
      confirmationToken: initial.confirmationToken,
    });
    expect(accepted.status).toBe(202);
    const pending = await accepted.json<SupporterManagement>();
    expect(pending).toMatchObject({
      viewerRef,
      state: "pending",
      acceptedAt: expect.any(String),
      stripeConfirmedAt: null,
    });
    const acceptedSecond = Math.floor(Date.parse(pending.acceptedAt ?? "") / 1000);
    expect(acceptedSecond).toBeGreaterThan(0);
    renewal = {
      ...invoice("in_renewal", [line(id, periodStart, through / 1000, { price: purchasedPrice })]),
      status_transitions: { paid_at: acceptedSecond, finalized_at: acceptedSecond },
    };
    expect((await management(account)).state).toBe("pending");
    expect(updates).toBe(0);
    reachable = true;
    const completed = await post(account, "cancel", {
      confirmationToken: pending.confirmationToken,
    });
    expect(completed.status).toBe(200);
    expect(await completed.json()).toMatchObject({
      viewerRef,
      state: "scheduled",
      stripeConfirmedAt: expect.any(String),
      acceptedAt: pending.acceptedAt,
      membership: { active: true, until: new Date(through).toISOString() },
    });
    lostResponse = false;
    expect(
      (await post(account, "cancel", { confirmationToken: initial.confirmationToken })).status,
    ).toBe(200);
    expect(updates).toBe(1);
    expect(await db.prepare("SELECT price_id FROM payment_cancellation_requests").first()).toEqual({
      price_id: purchasedPrice,
    });
    expect(
      await db
        .prepare(
          "SELECT invoice_id, finalized_at_ms, paid_at_ms FROM payment_cancellation_renewals",
        )
        .first(),
    ).toEqual({
      invoice_id: "in_renewal",
      finalized_at_ms: acceptedSecond * 1000,
      paid_at_ms: acceptedSecond * 1000,
    });
  },
);

test("退会受付は決済対象だけを停止台帳に渡し、元の受付時刻を維持する", async () => {
  const paying = await registered();
  const ordinary = await registered();
  await activeContract(paying, "sub_delete_fixture", Date.now() + 100000);
  for (const account of [paying, ordinary]) {
    await markDeleted(account.id);
    await db.batch(
      captureSupporterDeletion(
        db,
        { accountId: account.id, batchReceipt: `receipt-${account.id}` },
        7,
      ),
    );
  }
  expect(
    await db.prepare("SELECT account_id,updated_at_ms FROM payment_deletion_handoff").all(),
  ).toMatchObject({ results: [{ account_id: paying.id, updated_at_ms: 7 }] });
});

test("Portal は同じ契約向けの確認とカード限定の実設定を検査し、契約固有カードを安全側で拒む", async () => {
  const account = await registered();
  const id = "sub_portal_fixture";
  await activeContract(account, id, Date.now() + 50000);
  const configuration = "bpc_fixture";
  const methodId = "pmc_fixture";
  const settings = {
    ...env,
    SUPPORTER_PORTAL_CONFIGURATION_ID: configuration,
    SUPPORTER_PORTAL_PAYMENT_METHOD_CONFIGURATION_ID: methodId,
  };
  let customerUpdate = false;
  let pauseUnknown = true;
  let configurationOutage = false;
  let override: string | null = null;
  let portalSessions = 0;
  stripeOperationFixture((url, init) => {
    const remote = {
      ...subscription(id, account.ref),
      livemode: false,
      default_source: null,
      collection_method: "charge_automatically",
      default_payment_method: override,
    };
    const [item] = remote.items.data;
    remote.items.data = [{ ...item, quantity: 1 } as typeof item];
    if (url.pathname === `/v1/subscriptions/${id}`) return Response.json(remote);
    if (url.pathname === "/v1/subscriptions") return Response.json(list([remote]));
    if (url.pathname === "/v1/invoices") return Response.json(list([]));
    if (url.pathname === `/v1/billing_portal/configurations/${configuration}`) {
      if (configurationOutage) return Response.json({}, { status: 503 });
      return Response.json({
        id: configuration,
        active: true,
        livemode: false,
        is_default: false,
        application: null,
        login_page: { enabled: false },
        features: {
          payment_method_update: { enabled: true, payment_method_configuration: methodId },
          customer_update: { enabled: customerUpdate },
          invoice_history: { enabled: false },
          subscription_update: { enabled: false },
          subscription_cancel: { enabled: false },
          subscription_pause: pauseUnknown ? undefined : { enabled: false },
        },
      });
    }
    if (url.pathname === `/v1/payment_method_configurations/${methodId}`)
      return Response.json({
        id: methodId,
        active: true,
        livemode: false,
        is_default: false,
        application: null,
        parent: null,
        card: { available: true, display_preference: { value: "on" } },
        link: { available: false, display_preference: { value: "off" } },
      });
    if (url.pathname === "/v1/billing_portal/sessions") {
      portalSessions++;
      const body = new URLSearchParams(String(init?.body));
      expect(body.get("flow_data[type]")).toBe("payment_method_update");
      expect(body.get("return_url")).toBe(`${env.APP_ORIGIN}/account/supporter`);
      return Response.json({
        configuration,
        customer: customerId,
        livemode: false,
        flow: { type: "payment_method_update" },
        url: "https://billing.stripe.com/p/session/fixture",
      });
    }
    throw new Error("Unexpected Stripe call");
  });
  expect(await management(account, settings)).toMatchObject({
    state: "ready",
    confirmationToken: expect.any(String),
    cardUpdateAvailable: false,
  });
  pauseUnknown = false;
  configurationOutage = true;
  const unavailable = await management(account, settings);
  expect(unavailable).toMatchObject({
    state: "ready",
    confirmationToken: expect.any(String),
    cardUpdateAvailable: false,
  });
  expect(unavailable.cardUpdateToken).toBeUndefined();
  configurationOutage = false;
  const page = await management(account, settings);
  expect(page.cardUpdateAvailable).toBe(true);
  expect(page.cardUpdateToken).toEqual(expect.any(String));
  const portal = (token?: string) =>
    webRequest(
      `${supporterPath}/portal`,
      {
        method: "POST",
        headers: { ...account.headers, ...(token ? { "X-Supporter-Confirmation": token } : {}) },
        body: "{}",
      },
      settings,
    ).response;
  const wrongToken = await portal(page.confirmationToken);
  expect(wrongToken.status).toBe(409);
  expect(await wrongToken.json()).toEqual({
    code: "confirmation_required",
    viewerRef: page.viewerRef,
  });
  pauseUnknown = true;
  expect((await portal(page.cardUpdateToken)).status).toBe(409);
  pauseUnknown = false;
  customerUpdate = true;
  expect((await portal(page.cardUpdateToken)).status).toBe(409);
  customerUpdate = false;
  override = "pm_subscription_override";
  expect((await portal(page.cardUpdateToken)).status).toBe(409);
  expect(portalSessions).toBe(0);
  override = null;
  const opened = await portal(page.cardUpdateToken);
  expect(opened.status).toBe(200);
  expect((await opened.json<{ viewerRef?: string }>()).viewerRef).toBe(page.viewerRef);
  expect(portalSessions).toBe(1);
});

test("Checkout の復帰は資格を付与せず、署名イベントから初回・更新の実請求を照合する", async () => {
  const account = await registered();
  const settings = fixtureEnv(account);
  const input = await checkoutInput(account, settings);
  const id = "sub_from_checkout";
  const now = Math.floor(Date.now() / 1000);
  const end = now + 5000;
  let session: Record<string, unknown> = {};
  let closed = false;
  let renewal = false;
  const first = {
    ...invoice("in_initial", [line(id, now, end)]),
    billing_reason: "subscription_create",
  };
  const second = invoice("in_next", [line(id, end, end + 5000)]);
  stripeOperationFixture((url, init) => {
    if (url.pathname === "/v1/checkout/sessions" && init?.method === "POST") {
      const body = new URLSearchParams(String(init.body));
      session = {
        id: checkoutSession,

        consent: null,
        customer: null,
        subscription: null,
        livemode: false,
        mode: "subscription",
        currency: "jpy",
        amount_total: 480,
        payment_method_types: ["card"],
        metadata: { tb_attempt: body.get("metadata[tb_attempt]") },
        client_reference_id: account.ref,
        expires_at: Number(body.get("expires_at")),
      };
      return Response.json(session);
    }
    if (url.pathname.endsWith(checkoutSession))
      return Response.json(
        closed
          ? {
              ...session,
              status: "complete",
              customer: customerId,
              subscription: id,
              consent: { terms_of_service: "accepted" },
            }
          : { ...session, status: "open", url: "https://checkout.stripe.com/c/pay/fixture" },
      );
    if (url.pathname.endsWith("/line_items"))
      return Response.json(list([{ id: "li_fixture", price: { id: priceId }, quantity: 1 }]));
    if (url.pathname === `/v1/subscriptions/${id}`) {
      const sub = subscription(id, account.ref);
      return Response.json({
        ...sub,
        livemode: false,
        items: list([{ ...sub.items.data[0], quantity: 1 }]),
      });
    }
    if (url.pathname === "/v1/invoices")
      return Response.json(list(renewal ? [second, first] : [first]));
    throw new Error("Unexpected Stripe call");
  });
  const membership = async () => {
    const reply = await webRequest(supporterPath, { headers: account.headers }, settings).response;
    expect(reply.status).toBe(200);
    return reply.json<{ active: boolean }>();
  };
  expect((await post(account, "checkout", input, settings)).status).toBe(200);
  expect((await membership()).active).toBe(false);
  closed = true;
  await completeEvent({
    id: "evt_checkout_done",
    type: "checkout.session.completed",
    livemode: false,
    data: { object: { id: checkoutSession, subscription: id } },
  });
  expect((await membership()).active).toBe(true);
  expect(
    await db
      .prepare("SELECT paid_through_ms FROM payment_subscriptions WHERE subscription_id=?")
      .bind(id)
      .first(),
  ).toEqual({ paid_through_ms: end * 1000 });
  renewal = true;
  await completeEvent({
    id: "evt_renewed",
    type: "invoice.paid",
    livemode: false,
    data: { object: { id: second.id, parent: { subscription_details: { subscription: id } } } },
  });
  expect(
    await db
      .prepare("SELECT paid_through_ms FROM payment_subscriptions WHERE subscription_id=?")
      .bind(id)
      .first(),
  ).toEqual({ paid_through_ms: (end + 5000) * 1000 });
});
