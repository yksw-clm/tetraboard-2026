import { expect, test } from "vitest";
import {
  adminAccount,
  completeEvent,
  customerId,
  db,
  invoice,
  line,
  list,
  priceId,
  subscription,
  webRequest,
} from "./paymentFixtures";
import {
  activeContract,
  registered,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";
import {
  acceptWithdrawal,
  contractId,
  currentSec,
  invoiceId,
  receiptTimes,
  status,
  stripeWithdrawal,
} from "./withdrawalFixtures";

supporterOperationFixtures();

const itemId = "ii_unbound_item";
const firstInvoice = "in_first_destination";
const nextInvoice = "in_next_destination";
const item = (id: string, destination: string | null) => ({
  id,
  object: "invoiceitem",
  amount: 480,
  customer: customerId,
  livemode: false,
  parent: null,
  pricing: { type: "price_details", price_details: { price: priceId } },
  invoice: destination,
});

function destination(id: string, itemIdInInvoice: string | null, terminal = false) {
  return {
    ...invoice(id, []),
    customer: customerId,
    parent: null,
    currency: "jpy",
    status: terminal ? "void" : "open",
    auto_advance: !terminal,
    amount_paid: 0,
    lines: list(
      itemIdInInvoice
        ? [
            {
              ...line(contractId, 1, 10),
              parent: {
                type: "invoice_item_details",
                invoice_item_details: {
                  invoice_item: itemIdInInvoice,
                  subscription: null,
                  proration: false,
                },
              },
            },
          ]
        : [],
    ),
  };
}

async function cases(accountId: string) {
  const admin = await adminAccount();
  const send = (suffix: string, body: object) =>
    webRequest(
      "/api/admin/payments/withdrawals" + suffix,
      {
        method: "POST",
        headers: admin.headers,
        body: JSON.stringify(body),
      },
      admin.adminEnv,
    );
  return {
    read: async () =>
      (await send("", { accountId }).response).json<{
        requestedAtMs: number;
        generation: number;
        items: { issue: string; targetId: string; evidence: Record<string, unknown> }[];
      }>(),
    async refresh() {
      const { requestedAtMs, generation } = await this.read();
      const result = send("/reconcile", { accountId, requestedAtMs, generation, confirm: true });
      expect((await result.response).status).toBe(202);
      await result.settled();
    },
  };
}

test("初回の後続ページで別請求に付いた候補を保持し、503 と 404 の間も元受付を完了しない", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
  stripe.invoiceCount = 0;
  let detailStatus = 503;
  let terminal = false;
  const skipped = item("ii_other_price", "in_other_price");
  const foreign = item("ii_other_customer", "in_other_customer");
  const explicit = item("ii_other_contract", "in_other_contract");
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems") {
      expect(url.searchParams.get("customer")).toBe(customerId);
      if (!url.searchParams.has("starting_after"))
        return Response.json(
          list(
            [
              { ...foreign, customer: "cus_someone_else" },
              {
                ...explicit,
                parent: {
                  type: "subscription_details",
                  subscription_details: { subscription: "sub_other" },
                },
              },
              { ...skipped, pricing: { price_details: { price: "price_other" } } },
            ],
            true,
          ),
        );
      expect(url.searchParams.get("starting_after")).toBe(skipped.id);
      return Response.json(list([item(itemId, firstInvoice)]));
    }
    if (url.pathname === `/v1/invoiceitems/${itemId}`) {
      if (detailStatus === 404)
        return Response.json(
          { error: { type: "invalid_request_error", code: "resource_missing" } },
          { status: 404 },
        );
      return Response.json(item(itemId, firstInvoice), { status: detailStatus });
    }
    if (url.pathname === `/v1/invoices/${firstInvoice}`)
      return Response.json(destination(firstInvoice, itemId, terminal));
    if (url.pathname === "/v1/invoice_payments") return Response.json(list([]));
  };
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  const admin = await cases(account.id);
  const row = async () => (await admin.read()).items.find(({ targetId }) => targetId === itemId);
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await row()).toMatchObject({ evidence: { listedInvoiceId: firstInvoice } });
  detailStatus = 404;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await row()).toMatchObject({
    issue: "invoice_item_missing",
    evidence: { listedInvoiceId: firstInvoice },
  });
  detailStatus = 200;
  await admin.refresh();
  expect(await row()).toMatchObject({
    issue: "invoice_item_collection",
    evidence: { invoiceId: firstInvoice },
  });
  terminal = true;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(stripe.calls.filter((call) => /other_(price|customer|contract)/.test(call))).toEqual([]);
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});

test("最新の請求先への移動と署名削除で、以前の請求の未確定支払を消さない", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
  stripe.invoiceCount = 0;
  let latest: string | null = nextInvoice;
  let missing = false;
  let price = priceId;
  let invoiceFailure = true;
  let intentStatus = "processing";
  let paymentListed = true;
  const payment = {
    id: "inpay_old_destination",
    object: "invoice_payment",
    status: "canceled",
    amount_paid: null,
    invoice: firstInvoice,
    livemode: false,
    currency: "jpy",
    payment: { type: "payment_intent", payment_intent: "pi_old_destination" },
    status_transitions: { paid_at: null },
  };
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems")
      return Response.json(list(missing ? [] : [item(itemId, firstInvoice)]));
    if (url.pathname === `/v1/invoiceitems/${itemId}`)
      return missing
        ? Response.json(
            { error: { type: "invalid_request_error", code: "resource_missing" } },
            { status: 404 },
          )
        : Response.json({ ...item(itemId, latest), pricing: { price_details: { price } } });
    if (url.pathname === `/v1/invoices/${nextInvoice}`)
      return Response.json(destination(nextInvoice, latest ? itemId : null, true), {
        status: invoiceFailure ? 503 : 200,
      });
    if (url.pathname === `/v1/invoices/${firstInvoice}`)
      return Response.json(destination(firstInvoice, null));
    if (url.pathname === "/v1/payment_intents/pi_old_destination")
      return Response.json({
        id: "pi_old_destination",
        object: "payment_intent",
        livemode: false,
        currency: "jpy",
        amount_received: 0,
        customer: customerId,
        latest_charge: null,
        status: intentStatus,
      });
    if (url.pathname === "/v1/invoice_payments") {
      return Response.json(
        list(paymentListed && url.searchParams.get("invoice") === firstInvoice ? [payment] : []),
      );
    }
    if (url.pathname === `/v1/invoice_payments/${payment.id}`) return Response.json(payment);
  };
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  const admin = await cases(account.id);
  const row = async () => (await admin.read()).items.find(({ targetId }) => targetId === itemId);
  expect(await row()).toMatchObject({
    issue: "invoice_item_unverified",
    evidence: { listedInvoiceId: firstInvoice, invoiceId: nextInvoice },
  });
  invoiceFailure = false;
  await admin.refresh();
  expect(await row()).toMatchObject({
    evidence: { invoiceStatus: "void", blockingInvoiceId: firstInvoice },
  });
  paymentListed = false;
  latest = firstInvoice;
  price = "price_unrelated_after_move";
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await row()).toMatchObject({
    evidence: { status: "outside", blockingInvoiceId: firstInvoice },
  });
  latest = null;
  price = priceId;
  await admin.refresh();
  expect(await row()).toMatchObject({
    evidence: {
      invoiceId: null,
      listedInvoiceId: firstInvoice,
      invoiceIds: expect.arrayContaining([firstInvoice, nextInvoice]),
      blockingInvoiceId: firstInvoice,
    },
  });
  missing = true;
  await admin.refresh();
  expect(await row()).toMatchObject({
    issue: "invoice_item_missing",
    evidence: { listedInvoiceId: firstInvoice },
  });
  const times = (await receiptTimes(account.id))!;
  await completeEvent({
    id: "evt_stale_list_item_deleted",
    type: "invoiceitem.deleted",
    livemode: false,
    data: { object: item(itemId, null) },
    created: Math.floor(times.requested_at_ms / 1000) + 1,
  });
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await row()).toMatchObject({
    issue: "invoice_item_collection",
    evidence: {
      status: "deleted",
      blockingInvoiceId: firstInvoice,
      listedInvoiceId: firstInvoice,
    },
  });
  intentStatus = "canceled";
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(stripe.calls).toContain(`GET /v1/invoice_payments/${payment.id}`);
  expect(await receiptTimes(account.id)).toEqual(times);
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});

test.each([false, true])(
  "同じ項目の複数契約を一度ずつ確認し、最新価格を先頭の契約に限定しない %s",
  async (changedPrice) => {
    const account = await registered();
    const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
    stripe.invoiceCount = 0;
    const secondContract = "sub_withdrawal_second";
    const secondPrice = changedPrice ? "price_other_approved" : priceId;
    let secondEnded = false;
    let lastPrice = secondPrice;
    stripe.sessionHandler = (url, init) => {
      if (url.pathname === `/v1/subscriptions/${secondContract}`) {
        if (init?.method === "DELETE") secondEnded = true;
        const contract = subscription(secondContract, account.ref, secondPrice);
        return Response.json({
          ...contract,
          status: secondEnded ? "canceled" : "active",
          ended_at: secondEnded ? currentSec() : null,
          items: list(contract.items.data.map((entry) => ({ ...entry, quantity: 1 }))),
        });
      }
      if (url.pathname === "/v1/invoiceitems")
        return Response.json(list([item(itemId, firstInvoice)]));
      if (url.pathname === `/v1/invoiceitems/${itemId}`)
        return Response.json({
          ...item(itemId, firstInvoice),
          pricing: { price_details: { price: lastPrice } },
        });
      if (url.pathname === `/v1/invoices/${firstInvoice}`)
        return Response.json(destination(firstInvoice, itemId));
      if (url.pathname === "/v1/invoice_payments") return Response.json(list([]));
    };
    await activeContract(account, contractId, Date.now());
    await db
      .prepare(`INSERT INTO payment_subscriptions
      (subscription_id,account_id,stripe_customer_id,match_state,status,updated_at_ms,reconciled_price_id)
    VALUES(?,?,?,'matched','active',0,?)`)
      .bind(secondContract, account.id, customerId, secondPrice)
      .run();
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    const admin = await cases(account.id);
    const items = (await admin.read()).items.filter(({ targetId }) => targetId === itemId);
    expect(await status(accepted.receipt)).toBe("processing");
    expect(items).toEqual([
      expect.objectContaining({
        issue: "invoice_item_collection",
        evidence: expect.objectContaining({
          listedInvoiceId: firstInvoice,
          candidateContractIds: expect.arrayContaining([contractId, secondContract]),
        }),
      }),
    ]);
    lastPrice = "price_unrelated_after_lookup";
    await admin.refresh();
    expect(await status(accepted.receipt)).toBe("complete");
    expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call)).sort()).toEqual([
      `DELETE /v1/subscriptions/${contractId}`,
      `DELETE /v1/subscriptions/${secondContract}`,
    ]);
  },
);

test.each([false, true])(
  "入金済みの請求は元契約と実決済が確認できた場合だけ既存返金へ進める %s",
  async (owned) => {
    const account = await registered();
    const stripe = stripeWithdrawal(account.ref, currentSec() + 40);
    stripe.invoiceCount = 0;
    const dest = owned ? invoiceId : firstInvoice;
    stripe.sessionHandler = (url) => {
      if (url.pathname === "/v1/invoiceitems") return Response.json(list([item(itemId, dest)]));
      if (url.pathname === `/v1/invoiceitems/${itemId}`)
        return Response.json(owned ? { ...item(itemId, null), amount: 0 } : item(itemId, dest));
      if (!owned && url.pathname === `/v1/invoices/${dest}`)
        return Response.json({ ...destination(dest, itemId), status: "paid", amount_paid: 480 });
      if (!owned && url.pathname === "/v1/invoice_payments")
        return Response.json(
          list([
            {
              id: "inpay_mixed",
              object: "invoice_payment",
              status: "paid",
              amount_paid: 480,
              invoice: dest,
              livemode: false,
              currency: "jpy",
              payment: { type: "payment_intent", payment_intent: "pi_mixed" },
              status_transitions: { paid_at: currentSec() },
            },
          ]),
        );
    };
    await activeContract(account, contractId, Date.now());
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual(owned ? [480] : []);
    expect(await status(accepted.receipt)).toBe(owned ? "complete" : "processing");
    if (!owned) {
      const admin = await cases(account.id);
      expect((await admin.read()).items).toContainEqual(
        expect.objectContaining({
          targetId: itemId,
          issue: "invoice_item_payment",
          evidence: expect.objectContaining({ amountPaid: 480 }),
        }),
      );
    }
    expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual(
      owned
        ? [`DELETE /v1/subscriptions/${contractId}`, "POST /v1/refunds"]
        : [`DELETE /v1/subscriptions/${contractId}`],
    );
  },
);

test.each([
  { matchingLine: true, moved: false },
  { matchingLine: false, moved: false },
  { matchingLine: true, moved: true },
  { matchingLine: false, moved: true },
])(
  "最新の項目、明細、請求が対象外契約に一致した入金を区別する $matchingLine $moved",
  async ({ matchingLine, moved }) => {
    const account = await registered();
    const stripe = stripeWithdrawal(account.ref, currentSec() + 40);
    stripe.invoiceCount = 0;
    const excluded = "sub_explicitly_outside";
    const currentInvoice = moved ? "in_excluded_latest" : firstInvoice;
    stripe.sessionHandler = (url) => {
      if (url.pathname === "/v1/invoiceitems")
        return Response.json(list([item(itemId, firstInvoice)]));
      if (url.pathname === `/v1/invoiceitems/${itemId}`)
        return Response.json({
          ...item(itemId, currentInvoice),
          parent: {
            type: "subscription_details",
            subscription_details: { subscription: excluded },
          },
        });
      if (moved && url.pathname === `/v1/invoices/${firstInvoice}`)
        return Response.json(destination(firstInvoice, null, true));
      if (url.pathname === `/v1/invoices/${currentInvoice}`)
        return Response.json({
          ...destination(currentInvoice, null),
          status: "paid",
          amount_paid: 480,
          parent: {
            type: "subscription_details",
            subscription_details: { subscription: excluded },
          },
          lines: list([
            {
              ...line(excluded, 1, 10),
              parent: {
                type: "invoice_item_details",
                invoice_item_details: {
                  invoice_item: itemId,
                  subscription: matchingLine ? excluded : null,
                  proration: false,
                },
              },
            },
          ]),
        });
      if (url.pathname === "/v1/invoice_payments") {
        if (url.searchParams.get("invoice") !== currentInvoice) return Response.json(list([]));
        return Response.json(
          list([
            {
              id: "inpay_outside",
              object: "invoice_payment",
              status: "paid",
              invoice: currentInvoice,
              amount_paid: 480,
              livemode: false,
              currency: "jpy",
              payment: { type: "payment_intent", payment_intent: "pi_outside" },
              status_transitions: { paid_at: currentSec() },
            },
          ]),
        );
      }
    };
    await activeContract(account, contractId, Date.now());
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    expect(await status(accepted.receipt)).toBe(matchingLine ? "complete" : "processing");
    expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
      `DELETE /v1/subscriptions/${contractId}`,
    ]);
  },
);
