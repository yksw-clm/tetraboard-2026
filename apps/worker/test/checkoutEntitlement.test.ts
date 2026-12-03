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
    const paid = {
      ...invoice("in_first_entitlement", [line(id, now - 5, now + 5000)]),
      billing_reason: "subscription_create",
    };
    stripeOperationFixture((url, init) => {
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
        return Response.json(list([{ price: { id: priceId }, quantity: 1 }]));
      const complete = {
        ...session,
        status: "complete",
        customer: customerId,
        subscription: id,
        consent: { terms_of_service: remote === "accepted" ? "accepted" : null },
      };
      if (url.pathname.endsWith(checkoutSession))
        return Response.json(
          remote === "empty"
            ? { ...session, status: "open", url: "https://checkout.stripe.com/c/pay/fixture" }
            : complete,
        );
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
        const sub = subscription(id, account.ref);
        return Response.json({
          ...sub,
          metadata,
          created: now,
          livemode: false,
          items: list([{ ...sub.items.data[0], quantity: 1 }]),
        });
      }
      if (url.pathname === "/v1/invoices") return Response.json(list([paid]));
      throw new Error("Unexpected Stripe call");
    });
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
    await (await verifiedPaymentReconciler()).reconcileSubscription(id);
    expect((await currentMembership()).active).toBe(true);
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
