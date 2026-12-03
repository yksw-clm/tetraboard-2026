import { readD1SupporterMemberships } from "../src/adapters/payments/paymentMemberships";
import { maintainSupporterOperations } from "../src/adapters/payments/supporterRecovery";
import { expect, test } from "vitest";
import {
  completeEvent,
  customerId,
  db,
  invoice,
  line,
  list,
  priceId,
  subscription,
  supporterPath,
  verifiedPaymentReconciler,
  webRequest,
} from "./paymentFixtures";
import {
  activeContract,
  checkoutInput,
  checkoutSession,
  fixtureEnv,
  post,
  registered,
  stripeOperationFixture,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";

supporterOperationFixtures();

test.each([true, false])(
  "署名付き invoice と subscription が Checkout より先でも同意確認まで資格を止める modern=%s",
  async (modern) => {
    const account = await registered();
    const settings = fixtureEnv(account);
    const input = await checkoutInput(account, settings);
    const id = "sub_checkout_entitlement";
    const now = Math.floor(Date.now() / 1000);
    let session: Record<string, unknown> = {};
    let metadata: Record<string, string> = {};
    let remote: "empty" | "unavailable" | "no_terms" | "accepted" = "empty";
    let sessionOutage = false;
    let linesOutage = false;
    let customerOutage = false;
    let subscriptionOutage: "json" | "incomplete" | "stripe" | null = null;
    let stripAssociation = false;
    let otherSubscription = false;
    let oldVersion = false;
    let holdNextRead: { entered: () => void; release: Promise<void> } | undefined;
    const paid = {
      ...invoice("in_first_entitlement", [line(id, now - 5, now + 5000)]),
      billing_reason: "subscription_create",
    };
    const stripeReply: Parameters<typeof stripeOperationFixture>[0] = (url, init) => {
      if (url.pathname === "/v1/checkout/sessions" && init?.method === "POST") {
        const body = new URLSearchParams(String(init.body));
        const attempt = body.get("metadata[tb_attempt]")!;
        expect(body.get("subscription_data[metadata][tb_attempt]")).toBe(attempt);
        expect(body.get("subscription_data[metadata][tb_offer_version]")).toBe(input.offerVersion);
        metadata = modern
          ? { tb_ref: account.ref, tb_attempt: attempt, tb_offer_version: input.offerVersion! }
          : { tb_ref: account.ref };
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
          metadata: { tb_attempt: attempt },
          client_reference_id: account.ref,
          expires_at: Number(body.get("expires_at")),
        };
        return Response.json(session);
      }
      if (url.pathname.endsWith("/line_items"))
        return linesOutage
          ? Response.json({}, { status: 503 })
          : Response.json(list([{ id: "li_fixture", price: { id: priceId }, quantity: 1 }]));
      const complete = {
        ...session,
        status: "complete",
        customer: customerId,
        subscription: otherSubscription ? "sub_unrelated_checkout_proof" : id,
        ...(stripAssociation ? { metadata: {}, client_reference_id: null } : {}),
        consent: { terms_of_service: remote === "accepted" ? "accepted" : null },
      };
      if (url.pathname.endsWith(checkoutSession)) {
        if (sessionOutage) return Response.json({}, { status: 503 });
        const hold = holdNextRead;
        holdNextRead = undefined;
        if (hold) {
          hold.entered();
          return hold.release.then(() => Response.json(complete));
        }
        return Response.json(
          remote === "empty"
            ? { ...session, status: "open", url: "https://checkout.stripe.com/c/pay/fixture" }
            : complete,
        );
      }
      if (url.pathname === "/v1/checkout/sessions") {
        expect(url.searchParams.get("subscription")).toBe(id);
        if (remote === "unavailable")
          return Response.json({ error: { type: "api_error" } }, { status: 503 });
        if (remote === "empty") return Response.json(list([]));
        const cursor = url.searchParams.get("starting_after");
        return cursor
          ? Response.json(list([complete]))
          : Response.json(
              list(
                [
                  {
                    id: "cs_test_irrelevant",
                    metadata: null,
                    subscription: id,
                    livemode: false,
                    client_reference_id: null,
                  },
                ],
                true,
              ),
            );
      }
      if (url.pathname === `/v1/subscriptions/${id}`) {
        if (subscriptionOutage === "json") return Response.json({}, { status: 503 });
        if (subscriptionOutage === "stripe")
          return Response.json({ error: { type: "api_error" } }, { status: 503 });
        if (subscriptionOutage === "incomplete")
          return Response.json({ id, object: "subscription", livemode: false });
        const sub = subscription(id, account.ref);
        return Response.json({
          ...sub,
          metadata: oldVersion ? { ...metadata, tb_offer_version: "another-version" } : metadata,
          created: now,
          livemode: false,
          items: list([{ ...sub.items.data[0], quantity: 1 }]),
        });
      }
      if (url.pathname === "/v1/invoices") return Response.json(list([paid]));
      throw new Error("Unexpected Stripe call");
    };
    stripeOperationFixture(stripeReply, () =>
      customerOutage
        ? Response.json({ id: customerId }, { status: 503 })
        : Response.json({ id: customerId, livemode: false, balance: 0, invoice_settings: {} }),
    );
    const currentMembership = async () =>
      (await webRequest(supporterPath, { headers: account.headers }, settings).response).json<{
        active: boolean;
      }>();
    expect((await post(account, "checkout", input, settings)).status).toBe(200);
    // 更新前の Worker が誤って付与した資格も中央の照合で制限されます。
    await db
      .prepare(`INSERT INTO payment_subscriptions
    (subscription_id,account_id,stripe_customer_id,match_state,status,member_until_ms,updated_at_ms)
    VALUES (?,?,?,'matched','active',?,?)`)
      .bind(id, account.id, customerId, (now + 5000) * 1000, now * 1000)
      .run();
    expect((await currentMembership()).active).toBe(true);
    await completeEvent({
      id: "evt_checkout_origin_invoice",
      type: "invoice.paid",
      livemode: false,
      data: { object: { id: paid.id, parent: { subscription_details: { subscription: id } } } },
    });
    expect((await currentMembership()).active).toBe(false);
    remote = "unavailable";
    await completeEvent({
      id: "evt_checkout_origin_subscription",
      type: "customer.subscription.updated",
      livemode: false,
      data: { object: { id } },
    });
    expect((await currentMembership()).active).toBe(false);
    remote = "no_terms";
    if (modern) {
      await completeEvent({
        id: "evt_checkout_origin_no_terms",
        type: "checkout.session.completed",
        livemode: false,
        data: { object: { id: checkoutSession, subscription: id } },
      });
      expect(
        await db
          .prepare("SELECT issue FROM payment_checkout_sessions WHERE session_id=?")
          .bind(checkoutSession)
          .first(),
      ).toEqual({ issue: "missing_stripe_terms" });
    } else {
      await (await verifiedPaymentReconciler()).reconcileSubscription(id);
    }
    expect((await currentMembership()).active).toBe(false);
    remote = "accepted";
    const hook = (name: string) =>
      completeEvent({
        id: name,
        type: "checkout.session.completed",
        livemode: false,
        data: { object: { id: checkoutSession, subscription: id } },
      });
    subscriptionOutage = "json";
    await hook("evt_checkout_first_outage");
    expect((await currentMembership()).active).toBe(false);
    const outstanding = () =>
      db
        .prepare(`SELECT requested_gen>reconciled_gen AS pending,consent_offer_version
      FROM payment_checkout_sessions WHERE session_id=?`)
        .bind(checkoutSession)
        .first();
    expect(await outstanding()).toEqual({ pending: 1, consent_offer_version: null });
    subscriptionOutage = null;
    await maintainSupporterOperations(settings);
    expect((await currentMembership()).active).toBe(true);
    const evidence = () =>
      db
        .prepare(`SELECT account_id,subscription_id,customer_id,price_id,terms_consent,
      consent_offer_version,issue FROM payment_checkout_sessions WHERE session_id=?`)
        .bind(checkoutSession)
        .first();
    expect(await evidence()).toEqual({
      account_id: account.id,
      subscription_id: id,
      customer_id: customerId,
      price_id: priceId,
      consent_offer_version: input.offerVersion,
      terms_consent: "accepted",
      issue: null,
    });
    const reconcile = await verifiedPaymentReconciler();
    for (const failure of ["json", "incomplete", "stripe"] as const) {
      const eventId = `evt_checkout_subscription_outage_${failure}`;
      subscriptionOutage = failure;
      await hook(eventId);
      expect(await outstanding()).toEqual({
        pending: 1,
        consent_offer_version: input.offerVersion,
      });
      expect(await evidence()).toMatchObject({ issue: null, terms_consent: "accepted" });
      expect((await currentMembership()).active).toBe(true);
      const receipt = () =>
        db
          .prepare("SELECT processed_at_ms FROM payment_webhook_events WHERE event_id=?")
          .bind(eventId)
          .first();
      expect(await receipt()).toEqual({ processed_at_ms: null });
      subscriptionOutage = null;
      await maintainSupporterOperations(settings);
      expect(await outstanding()).toMatchObject({ pending: 0 });
      expect(await receipt()).toEqual({ processed_at_ms: expect.any(Number) });
    }
    customerOutage = true;
    await completeEvent({
      id: "evt_checkout_customer_outage",
      type: "checkout.session.completed",
      livemode: false,
      data: { object: { id: checkoutSession } },
    });
    expect(await outstanding()).toEqual({ pending: 1, consent_offer_version: input.offerVersion });
    expect((await currentMembership()).active).toBe(true);
    customerOutage = false;
    await maintainSupporterOperations(settings);
    expect(await outstanding()).toMatchObject({ pending: 0 });
    sessionOutage = true;
    await reconcile.reconcileSubscription(id);
    expect((await currentMembership()).active).toBe(true);
    expect(
      await db
        .prepare("SELECT checkout_retry FROM payment_subscriptions WHERE subscription_id=?")
        .bind(id)
        .first(),
    ).toEqual({ checkout_retry: 1 });
    expect(
      (await readD1SupporterMemberships(db, [account.id], (now + 5000 + 86400) * 1000)).get(
        account.id,
      )?.active,
    ).toBe(false);
    sessionOutage = false;
    linesOutage = true;
    await reconcile.reconcileSubscription(id);
    expect((await currentMembership()).active).toBe(true);
    remote = "no_terms";
    await reconcile.reconcileSubscription(id);
    expect(await evidence()).toMatchObject({
      issue: "missing_stripe_terms",
      consent_offer_version: null,
    });
    expect((await currentMembership()).active).toBe(false);

    linesOutage = false;
    remote = "accepted";
    await reconcile.reconcileSubscription(id);
    expect((await currentMembership()).active).toBe(true);
    otherSubscription = true;
    await reconcile.reconcileSubscription(id);
    expect(await evidence()).toMatchObject({
      subscription_id: id,
      issue: "ownership",
      consent_offer_version: null,
    });
    expect((await currentMembership()).active).toBe(false);
    otherSubscription = false;
    await reconcile.reconcileSubscription(id);
    expect((await currentMembership()).active).toBe(true);

    if (modern) {
      oldVersion = true;
      sessionOutage = true;
      await reconcile.reconcileSubscription(id);
      expect((await currentMembership()).active).toBe(false);
      expect(await evidence()).toMatchObject({ consent_offer_version: null });
      sessionOutage = false;
      oldVersion = false;
      await reconcile.reconcileSubscription(id);
      expect((await currentMembership()).active).toBe(true);
    }

    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    holdNextRead = { entered: entered.resolve, release: release.promise };
    const stale = reconcile.reconcileSubscription(id);
    await entered.promise;
    stripAssociation = true;
    await completeEvent({
      id: "evt_checkout_new_conflict",
      type: "checkout.session.completed",
      livemode: false,
      data: { object: { id: checkoutSession, subscription: id } },
    });
    expect(await evidence()).toMatchObject({ issue: "ownership", consent_offer_version: null });
    release.resolve();
    await stale;
    expect((await currentMembership()).active).toBe(false);
    stripAssociation = false;
    await reconcile.reconcileSubscription(id);
    expect((await currentMembership()).active).toBe(true);

    const oldNegativeEntered = Promise.withResolvers<void>();
    const oldNegativeRelease = Promise.withResolvers<void>();
    remote = "no_terms";
    holdNextRead = { entered: oldNegativeEntered.resolve, release: oldNegativeRelease.promise };
    const staleNegative = reconcile.reconcileSubscription(id);
    await oldNegativeEntered.promise;
    remote = "accepted";
    await completeEvent({
      id: "evt_checkout_new_confirmation",
      type: "checkout.session.completed",
      livemode: false,
      data: { object: { id: checkoutSession, subscription: id } },
    });
    oldNegativeRelease.resolve();
    await staleNegative;
    expect(await evidence()).toMatchObject({
      terms_consent: "accepted",
      consent_offer_version: input.offerVersion,
    });
    expect((await currentMembership()).active).toBe(true);

    await db
      .prepare("UPDATE payment_accounts SET stripe_customer_id=? WHERE account_id=?")
      .bind("cus_wrong", account.id)
      .run();
    await reconcile.reconcileSubscription(id);
    expect(await evidence()).toMatchObject({ issue: "ownership", consent_offer_version: null });
    expect((await currentMembership()).active).toBe(false);
  },
);

test("以前に確認済みの TB-193 は Checkout 一覧を追加取得できなくても資格を維持する", async () => {
  const account = await registered();
  const id = "sub_pre_checkout";
  const now = Math.floor(Date.now() / 1000);
  await activeContract(account, id, (now + 5000) * 1000);
  await db
    .prepare("UPDATE payment_subscriptions SET checkout_consent='legacy' WHERE subscription_id=?")
    .bind(id)
    .run();
  let lists = 0;
  stripeOperationFixture((url) => {
    if (url.pathname === "/v1/checkout/sessions") {
      lists++;
      return Response.json({}, { status: 403 });
    }
    if (url.pathname === `/v1/subscriptions/${id}`)
      return Response.json(subscription(id, account.ref));
    if (url.pathname === "/v1/invoices")
      return Response.json(list([invoice("in_pre_checkout", [line(id, now - 5, now + 10000)])]));
    throw new Error("Unexpected Stripe call");
  });
  await (await verifiedPaymentReconciler()).reconcileSubscription(id);
  expect(lists).toBe(0);
  expect(
    await db
      .prepare(
        "SELECT checkout_consent,paid_through_ms,member_until_ms FROM payment_subscriptions WHERE subscription_id=?",
      )
      .bind(id)
      .first(),
  ).toEqual({
    checkout_consent: "legacy",
    paid_through_ms: (now + 10000) * 1000,
    member_until_ms: (now + 10000 + 86400) * 1000,
  });
});
