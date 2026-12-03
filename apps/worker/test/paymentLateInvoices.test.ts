import { hourMs } from "@tetraboard/context-payments";
import { expect, test, vi } from "vitest";
import { paymentConfig } from "../src/adapters/payments/config";
import { maintainPayments } from "../src/adapters/payments/reconciliation";
import {
  adminAccount,
  completeEvent,
  db,
  env,
  installStripe,
  invoice,
  line,
  list,
  paymentAccount,
  paymentFixtures,
  postEvent,
  stripeReconciliationHttp,
  subscription,
  subscriptionEvent,
  subscriptionRow,
} from "./paymentFixtures";

paymentFixtures();

const config = paymentConfig(env)!;

function invoicePaid(id: string, subscriptionId: string) {
  return {
    id,
    type: "invoice.paid",
    livemode: false,
    data: { object: { parent: { subscription_details: { subscription: subscriptionId } } } },
  };
}

test.each(["webhook", "cron", "admin"])(
  "%s で作成が先で支払いが後の更新を取り込む",
  async (entry) => {
    const account = await adminAccount();
    const id = "sub_late_invoice";
    const contracts = { [id]: subscription(id, account.ref) };
    const start = Math.floor(Date.now() / 1000) - 1000;
    const old = invoice("in_first", [line(id, start, start + 500)]);
    const late = invoice("in_late", [line(id, start + 500, start + 5000)]);
    const change = {
      ...invoice("in_change", [line(id, start + 900, start + 6000)]),
      billing_reason: "subscription_update",
    };
    installStripe(contracts, { [id]: [change, old] });
    await completeEvent(subscriptionEvent("evt_change", id));
    expect(await subscriptionRow(id)).toMatchObject({ paid_through_ms: (start + 500) * 1000 });

    installStripe(contracts, { [id]: [change, late, old] });
    if (entry === "webhook") await completeEvent(invoicePaid("evt_late", id));
    else if (entry === "cron") {
      await db
        .prepare("UPDATE payment_subscriptions SET reconciled_at_ms=? WHERE subscription_id=?")
        .bind(Date.now() - 25 * hourMs, id)
        .run();
      vi.spyOn(console, "info").mockImplementation(() => {});
      await maintainPayments(db, config, Date.UTC(2026, 11, 3));
    } else {
      expect(await (await account.reconcile()).json()).toMatchObject({
        nextCursor: { phase: "known", after: null },
      });
      expect(await (await account.reconcile({ phase: "known", after: null })).json()).toMatchObject(
        {
          nextCursor: null,
          summary: { pending: 0 },
        },
      );
    }
    expect(await subscriptionRow(id)).toMatchObject({
      paid_through_ms: (start + 5000) * 1000,
      member_until_ms: (start + 5000) * 1000 + 24 * hourMs,
    });

    await completeEvent(subscriptionEvent("evt_out_of_order", id, "customer.subscription.created"));
    expect(await subscriptionRow(id)).toMatchObject({ paid_through_ms: (start + 5000) * 1000 });
  },
);

test("後から支払われた初回の開始を firstPaidAt に取り込む", async () => {
  const account = await paymentAccount();
  const id = "sub_late_first";
  const contracts = { [id]: subscription(id, account.ref) };
  const start = Math.floor(Date.now() / 1000) - 500;
  const renewal = invoice("in_later_renewal", [line(id, start + 100, start + 5000)]);
  const first = {
    ...invoice("in_late_first", [line(id, start, start + 100)]),
    billing_reason: "subscription_create",
  };
  installStripe(contracts, { [id]: [renewal] });
  await completeEvent(invoicePaid("evt_later_renewal", id));
  expect(await subscriptionRow(id)).toMatchObject({ first_paid_at_ms: (start + 100) * 1000 });
  installStripe(contracts, { [id]: [renewal, first] });
  await completeEvent(invoicePaid("evt_late_first", id));
  expect(await subscriptionRow(id)).toMatchObject({
    first_paid_at_ms: start * 1000,
    paid_through_ms: (start + 5000) * 1000,
  });
});

test("一覧走査中に支払われた古い請求書は通知の次の世代で先頭から取り込む", async () => {
  const account = await paymentAccount();
  const id = "sub_paid_during_scan";
  const contract = subscription(id, account.ref);
  const start = Math.floor(Date.now() / 1000) - 500;
  const laterChange = {
    ...invoice("in_after_renewal", [line(id, start + 300, start + 9000)]),
    billing_reason: "subscription_update",
  };
  const first = invoice("in_paid_first", [line(id, start, start + 1000)]);
  const late = {
    ...invoice("in_paid_during_scan", [line(id, start + 1000, start + 2000)]),
    created: start + 100,
  };
  installStripe({ [id]: contract }, { [id]: [laterChange, first] });
  await completeEvent(invoicePaid("evt_before_scan", id));

  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let listingStarts = 0;
  stripeReconciliationHttp(async (url) => {
    if (url.pathname !== "/v1/invoices") return Response.json(contract);
    const after = url.searchParams.get("starting_after");
    if (after === null) {
      listingStarts++;
      return Response.json(list([laterChange], true));
    }
    expect(after).toBe(laterChange.id);
    if (listingStarts !== 1) return Response.json(list([late, first]));
    reached.resolve();
    await release.promise;
    return Response.json(list([first]));
  });

  const hook = await postEvent(
    subscriptionEvent("evt_scan_started", id, "customer.subscription.updated"),
  );
  try {
    expect((await hook.response).status).toBe(200);
    await reached.promise;
    await completeEvent(invoicePaid("evt_paid_during_scan", id));
    expect(await subscriptionRow(id)).toMatchObject({
      reconciled_gen: 1,
      requested_gen: 3,
      paid_through_ms: (start + 1000) * 1000,
    });
  } finally {
    release.resolve();
    await hook.settled();
  }
  expect(listingStarts).toBe(2);
  expect(await subscriptionRow(id)).toMatchObject({
    reconciled_gen: 3,
    requested_gen: 3,
    paid_through_ms: (start + 2000) * 1000,
  });
});
