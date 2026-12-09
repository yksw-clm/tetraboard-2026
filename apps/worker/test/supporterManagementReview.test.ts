import { maintainConfiguredPayments } from "../src/adapters/payments/reconciliation";
import { paymentConfig } from "../src/adapters/payments/config";
import { expect, test } from "vitest";
import { maintainSupporterOperations } from "../src/adapters/payments/supporterRecovery";
import {
  completeEvent,
  db,
  env,
  invoice,
  line,
  list,
  priceId,
  stripeAccountId,
  subscription,
  verifiedPaymentReconciler,
} from "./paymentFixtures";
import {
  activeContract,
  management,
  post,
  registered,
  stripeOperationFixture,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";

supporterOperationFixtures();

test("Customer の契約一覧の2ページ目の503を所有関係の判定に使わない", async () => {
  const account = await registered();
  const id = "sub_customer_list_first";
  await activeContract(account, id, Date.now() + 100_000);
  const sub = subscription(id, account.ref);
  const current = { ...sub, items: list([{ ...sub.items.data[0], quantity: 1 }]) };
  let unavailable = true;
  let writes = 0;
  stripeOperationFixture((url, init) => {
    if (init?.method === "POST") writes++;
    if (url.pathname === `/v1/subscriptions/${id}`) return Response.json(current);
    if (url.pathname === "/v1/subscriptions") {
      if (!url.searchParams.has("starting_after")) return Response.json(list([current], true));
      const another = { ...current, id: "sub_customer_list_second" };
      return unavailable
        ? Response.json(list([]), { status: 503 })
        : Response.json(list([another]));
    }
    throw new Error("Unexpected Stripe call");
  });
  const page = await management(account);
  expect(page.state).toBe("ready");
  expect(page.nextRenewalAt).toBeUndefined();
  expect(page.cardUpdateToken).toBeUndefined();
  const reply = await post(account, "cancel", { confirmationToken: page.confirmationToken });
  expect(reply.status).toBe(202);
  expect(await reply.json()).toMatchObject({ state: "pending", stripeConfirmedAt: null });
  expect(writes).toBe(0);
  unavailable = false;
  const conflict = await management(account);
  expect(conflict.state).toBe("pending");
  expect(conflict.confirmationToken).toBeUndefined();
  expect(
    await db
      .prepare(
        "SELECT management_conflict_at_ms FROM payment_subscriptions WHERE subscription_id=?",
      )
      .bind(id)
      .first(),
  ).toEqual({ management_conflict_at_ms: expect.any(Number) });
  expect(writes).toBe(0);
});

test.each([priceId, "price_retired_review"])(
  "Stripe 障害中も一意な既存契約の初回解約を受付する %s",
  async (purchasedPrice) => {
    const account = await registered();
    const id = "sub_outage_before_view";
    await activeContract(account, id, Date.now() + 100000);
    if (purchasedPrice !== priceId)
      await db
        .prepare(`INSERT INTO payment_checkout_sessions
    (session_id,account_id,stripe_account_id,livemode,subscription_id,price_id,status,verified)
    VALUES ('cs_test_retired_review',?,?,0,?,?,'complete',1)`)
        .bind(account.id, stripeAccountId, id, purchasedPrice)
        .run();
    let writes = 0;
    let mismatch = false;
    stripeOperationFixture((url, init) => {
      if (init?.method === "POST") writes++;
      if (mismatch && url.pathname === `/v1/subscriptions/${id}`)
        return Response.json({ ...subscription(id, account.ref, "price_other"), livemode: false });
      throw new Error("Stripe subscription unavailable");
    });
    const page = await management(account);
    expect(page).toMatchObject({
      state: "ready",
      acceptedAt: null,
      confirmationToken: expect.any(String),
      cardUpdateAvailable: false,
    });
    const accepted = await post(account, "cancel", { confirmationToken: page.confirmationToken });
    expect(accepted.status).toBe(202);
    expect(await accepted.json()).toMatchObject({
      state: "pending",
      acceptedAt: expect.any(String),
      stripeConfirmedAt: null,
    });
    expect(
      await db
        .prepare("SELECT price_id,subscription_id FROM payment_cancellation_requests")
        .first(),
    ).toEqual({ price_id: purchasedPrice, subscription_id: id });
    expect(writes).toBe(0);
    mismatch = true;
    const mismatched = await management(account);
    expect(mismatched.confirmationToken).toBeUndefined();
    mismatch = false;
    expect(
      (await post(account, "cancel", { confirmationToken: page.confirmationToken })).status,
    ).toBe(409);
    expect(writes).toBe(0);
  },
);

test("オフライン表示後に別の契約が判明すると古い確認で受付しない", async () => {
  const account = await registered();
  await activeContract(account, "sub_site_only_review", Date.now() + 100000);
  stripeOperationFixture(() => {
    throw new Error("Stripe subscription unavailable");
  });
  const page = await management(account);
  await db
    .prepare(`INSERT INTO payment_subscriptions
    (subscription_id,account_id,stripe_customer_id,match_state,status,updated_at_ms)
    SELECT 'sub_new_conflict',account_id,stripe_customer_id,'matched','active',0
    FROM payment_subscriptions WHERE subscription_id='sub_site_only_review'`)
    .run();
  expect(
    (await post(account, "cancel", { confirmationToken: page.confirmationToken })).status,
  ).toBe(409);
  expect(await db.prepare("SELECT id FROM payment_cancellation_requests").first()).toBeNull();
});

test.each(["webhook", "admin", "cron"] as const)(
  "受付前に確定した後払い更新を一度だけ調査に残す %s",
  async (source) => {
    const account = await registered();
    const id = "sub_dunning_after_cancel";
    const at = Math.floor(Date.now() / 1000);
    await activeContract(account, id, (at - 300) * 1000);
    let reflected = false;
    let paid = false;
    let updates = 0;
    let renewalUnavailable = source === "cron";
    stripeOperationFixture((url, init) => {
      const remote = subscription(id, account.ref);
      const contract = {
        ...remote,
        livemode: false,
        cancel_at_period_end: reflected,
        collection_method: "charge_automatically",
        default_source: null,
        default_payment_method: null,
        items: list([{ ...remote.items.data[0], quantity: 1, current_period_end: at + 10_000 }]),
      };
      if (url.pathname === "/v1/subscriptions") return Response.json(list([contract]));
      if (url.pathname === `/v1/subscriptions/${id}`) {
        if (init?.method === "POST") {
          updates++;
          reflected = true;
        }
        return Response.json({ ...contract, cancel_at_period_end: reflected });
      }
      if (url.pathname === "/v1/checkout/sessions") return Response.json(list([]));
      if (url.pathname === "/v1/invoices") {
        if (renewalUnavailable && !url.searchParams.has("status"))
          return Response.json(list([]), { status: 503 });
        const renewal = invoice("in_dunning", [line(id, at - 300, at + 10000)]);
        const invoices = [
          {
            ...renewal,
            status: paid ? "paid" : "open",
            status_transitions: { finalized_at: at - 300, paid_at: paid ? at - 5 : null },
          },
          ...(paid
            ? [
                {
                  ...renewal,
                  id: "in_wrong_price",
                  lines: list([line(id, at - 5, at + 10000, { price: "price_other" })]),
                },
                { ...renewal, id: "in_no_charge", amount_paid: 0 },
                {
                  ...renewal,
                  id: "in_initial_irrelevant",
                  billing_reason: "subscription_create",
                },
                { ...renewal, id: "in_wrong_owner", customer: "cus_other" },
                {
                  ...renewal,
                  id: "in_wrong_subscription",
                  parent: {
                    type: "subscription_details",
                    subscription_details: { subscription: "sub_other" },
                  },
                },
              ]
            : []),
        ];
        if (paid && url.searchParams.get("status") === "paid") {
          if (!url.searchParams.has("starting_after"))
            return Response.json(list([invoices[1]], true));
          expect(url.searchParams.get("starting_after")).toBe("in_wrong_price");
          return Response.json(list([invoices[0], ...invoices.slice(2)]));
        }
        return Response.json(list(invoices));
      }
      throw new Error("Unexpected Stripe call");
    });
    const view = await management(account);
    expect(view.nextRenewalAt).toBe(new Date((at + 10_000) * 1000).toISOString());
    expect(view.paidThrough).toBe(new Date((at - 300) * 1000).toISOString());
    const accepted = await post(account, "cancel", { confirmationToken: view.confirmationToken });
    expect(accepted.status).toBe(renewalUnavailable ? 202 : 200);
    expect(await accepted.json()).not.toHaveProperty("nextRenewalAt");
    if (renewalUnavailable) {
      const renewal = () =>
        db
          .prepare(`SELECT status,first_reflected_at_ms,renewal_checked_at_ms
      FROM payment_cancellation_requests WHERE subscription_id=?`)
          .bind(id)
          .first();
      expect(await renewal()).toEqual({
        status: "pending",
        first_reflected_at_ms: expect.any(Number),
        renewal_checked_at_ms: null,
      });
      renewalUnavailable = false;
      await db.prepare("UPDATE payment_cancellation_requests SET next_attempt_at_ms=0").run();
      await maintainSupporterOperations(env);
      expect(await renewal()).toMatchObject({
        status: "scheduled",
        renewal_checked_at_ms: expect.any(Number),
      });
    }
    expect(
      await db.prepare("SELECT invoice_id FROM payment_cancellation_renewals").first(),
    ).toBeNull();
    await db
      .prepare(
        "UPDATE payment_cancellation_requests SET accepted_at_ms=?,first_reflected_at_ms=? WHERE subscription_id=?",
      )
      .bind((at - 120) * 1000, (at - 60) * 1000, id)
      .run();
    paid = true;
    if (source === "admin")
      await (
        await verifiedPaymentReconciler()
      ).reconcileAllPayments({ phase: "known", after: null });
    if (source === "cron") {
      await db
        .prepare("UPDATE payment_subscriptions SET reconciled_at_ms=0 WHERE subscription_id=?")
        .bind(id)
        .run();
      await maintainConfiguredPayments(env, paymentConfig(env));
    }
    if (source !== "webhook") {
      expect(
        (await db.prepare("SELECT event_id FROM payment_webhook_events").all()).results,
      ).toHaveLength(0);
      expect(
        await db.prepare("SELECT paid_at_ms FROM payment_cancellation_renewals").first(),
      ).toEqual({ paid_at_ms: (at - 5) * 1000 });
    }
    for (const idSuffix of ["first", "second"]) {
      await completeEvent({
        id: `evt_dunning_${idSuffix}`,
        type: "invoice.paid",
        livemode: false,
        data: {
          object: { id: "in_dunning", parent: { subscription_details: { subscription: id } } },
        },
      });
      await maintainSupporterOperations(env);
    }
    expect(
      (await db.prepare("SELECT invoice_id,paid_at_ms FROM payment_cancellation_renewals").all())
        .results,
    ).toEqual([{ invoice_id: "in_dunning", paid_at_ms: (at - 5) * 1000 }]);
    expect(updates).toBe(1);
  },
);
