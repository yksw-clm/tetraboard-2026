import { expect, test } from "vitest";
import {
  completeEvent,
  installStripe,
  invoice,
  line,
  paymentAccount,
  paymentFixtures,
  subscription,
  subscriptionEvent,
  supporterPath,
  webRequest,
} from "./paymentFixtures";

paymentFixtures();

test("0円で完了した初回請求書から資格を付与しない", async () => {
  const account = await paymentAccount();
  const id = "sub_zero_evidence";
  const start = Math.floor(Date.now() / 1000) - 100;
  const paid = {
    ...invoice("in_zero", [{ ...line(id, start, start + 1000), amount: 0 }]),
    amount_paid: 0,
    created: start,
    billing_reason: "subscription_create",
    status_transitions: { finalized_at: null, paid_at: start },
  };
  installStripe({ [id]: subscription(id, account.ref) }, { [id]: [paid] });
  await completeEvent(subscriptionEvent("evt_zero_evidence", id));
  const response = await webRequest(supporterPath, { headers: { Cookie: account.cookie } })
    .response;
  expect(await response.json()).toMatchObject({ active: false, until: null });
});

test.each([
  "balance",
  "proration",
  "one-off",
  "subscription_update",
  "without_paid_at",
  "negative_line",
])("初回の支払い期間を作らない証跡 %s", async (kind) => {
  const account = await paymentAccount();
  const id = "sub_no_payment_evidence";
  const start = Math.floor(Date.now() / 1000) - 100;
  const item = line(id, start, start + 1000, {
    proration: kind === "proration",
    amount: kind === "negative_line" ? -480 : 480,
  });
  if (kind === "one-off") {
    item.parent = {
      type: "invoice_item_details",
      subscription_item_details: null,
      invoice_item_details: {
        invoice_item: "ii_single",
        proration: false,
        proration_details: null,
        subscription: id,
      },
    };
  }
  const paid = {
    ...invoice("in_no_payment_evidence", [item]),
    amount_paid: kind === "balance" ? 0 : 480,
    billing_reason: kind === "subscription_update" ? "subscription_update" : "subscription_create",
    status_transitions: { finalized_at: null, paid_at: kind === "without_paid_at" ? null : start },
  };
  installStripe({ [id]: subscription(id, account.ref) }, { [id]: [paid] });
  await completeEvent(subscriptionEvent("evt_no_payment_evidence", id));
  const response = await webRequest(supporterPath, { headers: { Cookie: account.cookie } })
    .response;
  expect(await response.json()).toMatchObject({ active: false, until: null });
});

test("正規の初回と更新で資格を付与し、0円の更新で期限を伸ばさない", async () => {
  const account = await paymentAccount();
  const id = "sub_payment_evidence";
  const contracts = { [id]: { ...subscription(id, account.ref), cancel_at_period_end: true } };
  const start = Math.floor(Date.now() / 1000) - 100;
  const end = start + 1000;
  const read = async () =>
    (await webRequest(supporterPath, { headers: { Cookie: account.cookie } }).response).json();
  installStripe(contracts, {});
  await completeEvent(subscriptionEvent("evt_before_payment", id));
  expect(await read()).toMatchObject({ active: false, firstPaidAt: null });

  const first = {
    ...invoice("in_first_payment", [line(id, start, end)]),
    billing_reason: "subscription_create",
  };
  installStripe(contracts, { [id]: [first] });
  await completeEvent(subscriptionEvent("evt_first_payment", id, "customer.subscription.updated"));
  expect(await read()).toMatchObject({ active: true, until: new Date(end * 1000).toISOString() });

  const zero = {
    ...invoice("in_zero_renewal", [line(id, end, end + 1000, { amount: 0 })]),
    amount_paid: 0,
  };
  const offset = {
    ...invoice("in_offset_renewal", [line(id, end + 1, end + 1001)]),
    amount_paid: 0,
  };
  installStripe(contracts, { [id]: [offset, zero, first] });
  await completeEvent(subscriptionEvent("evt_zero_renewal", id, "customer.subscription.updated"));
  expect(await read()).toMatchObject({
    active: true,
    until: new Date(end * 1000).toISOString(),
    firstPaidAt: new Date(start * 1000).toISOString(),
  });

  const renewal = invoice("in_positive_renewal", [line(id, end + 1, end + 2000)]);
  const network = installStripe(contracts, { [id]: [renewal, zero, first] });
  network.mockClear();
  await completeEvent(
    subscriptionEvent("evt_positive_renewal", id, "customer.subscription.updated"),
  );
  expect(await read()).toMatchObject({
    active: true,
    firstPaidAt: new Date(start * 1000).toISOString(),
    until: new Date((end + 2000) * 1000).toISOString(),
  });
  const [invoiceUrl] = network.mock.calls
    .map(([url]) => new URL(String(url)))
    .filter((url) => url.pathname === "/v1/invoices");
  expect(invoiceUrl.searchParams.has("created[gte]")).toBe(false);
});
