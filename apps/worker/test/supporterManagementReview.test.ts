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

test("受付前に確定し Stripe の解約予約確認後に支払われた更新を一度だけ調査に残す", async () => {
  const account = await registered();
  const id = "sub_dunning_after_cancel";
  const at = Math.floor(Date.now() / 1000);
  await activeContract(account, id, (at - 300) * 1000);
  let reflected = false;
  let paid = false;
  let updates = 0;
  stripeOperationFixture((url, init) => {
    const remote = subscription(id, account.ref);
    const contract = {
      ...remote,
      livemode: false,
      cancel_at_period_end: reflected,
      collection_method: "charge_automatically",
      default_source: null,
      default_payment_method: null,
      items: list([{ ...remote.items.data[0], quantity: 1 }]),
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
      const renewal = invoice("in_dunning", [line(id, at - 300, at + 10000)]);
      return Response.json(
        list([
          {
            ...renewal,
            status: paid ? "paid" : "open",
            status_transitions: { finalized_at: at - 300, paid_at: paid ? at + 300 : null },
          },
        ]),
      );
    }
    throw new Error("Unexpected Stripe call");
  });
  const view = await management(account);
  expect(
    (await post(account, "cancel", { confirmationToken: view.confirmationToken })).status,
  ).toBe(200);
  expect(
    await db.prepare("SELECT invoice_id FROM payment_cancellation_renewals").first(),
  ).toBeNull();
  paid = true;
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
  ).toEqual([{ invoice_id: "in_dunning", paid_at_ms: (at + 300) * 1000 }]);
  expect(updates).toBe(1);
});
