import { expect, test } from "vitest";
import { completeEvent, customerId, line, list } from "./paymentFixtures";
import {
  activeContract,
  registered,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";
import {
  cases,
  destination,
  firstInvoice,
  item,
  itemId,
  nextInvoice,
} from "./withdrawalInvoiceItemFixtures";
import {
  acceptWithdrawal,
  contractId,
  currentSec,
  receiptTimes,
  status,
  stripeWithdrawal,
} from "./withdrawalFixtures";

supporterOperationFixtures();

const outside = "sub_outside_current";
const different = "sub_other_current";
const parent = (subscription: string) => ({
  type: "subscription_details",
  subscription_details: { subscription },
});
const itemLine = (id: string, subscription: string | null, linkedItem = itemId) => ({
  ...line(contractId, 1, 10),
  id,
  parent: {
    type: "invoice_item_details",
    invoice_item_details: { invoice_item: linkedItem, subscription, proration: false },
  },
});

test.each([
  { label: "明細なし", invoiceParent: different, itemParent: outside, lines: [] },
  {
    label: "別項目のみ",
    invoiceParent: different,
    itemParent: outside,
    lines: [itemLine("il_other", different, "ii_other")],
  },
  {
    label: "同じ項目の明細が別契約",
    invoiceParent: outside,
    itemParent: outside,
    lines: [itemLine("il_current", different)],
  },
  {
    label: "同じ項目の明細の親が未確定",
    invoiceParent: outside,
    itemParent: outside,
    lines: [itemLine("il_current", null)],
  },
  {
    label: "項目の親が未確定",
    invoiceParent: outside,
    itemParent: null,
    lines: [itemLine("il_current", outside)],
  },
  {
    label: "請求の親が未確定",
    invoiceParent: null,
    itemParent: outside,
    lines: [itemLine("il_current", outside)],
  },
  {
    label: "対象契約の請求に別契約の項目",
    invoiceParent: contractId,
    itemParent: outside,
    lines: [itemLine("il_current", outside)],
  },
])("現在の draft の帰属がそろうまで元受付で保留する $label", async (fixture) => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
  stripe.invoiceCount = 0;
  let reflected = false;
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems")
      return Response.json(list([item(itemId, firstInvoice)]));
    if (url.pathname === `/v1/invoiceitems/${itemId}`) {
      const subscription = reflected ? outside : fixture.itemParent;
      return Response.json({
        ...item(itemId, firstInvoice),
        parent: subscription ? parent(subscription) : null,
      });
    }
    if (url.pathname === `/v1/invoices/${firstInvoice}`) {
      const subscription = reflected ? outside : fixture.invoiceParent;
      return Response.json({
        ...destination(firstInvoice, null),
        status: "draft",
        parent: subscription ? parent(subscription) : null,
        lines: list(reflected ? [itemLine("il_current", outside)] : fixture.lines),
      });
    }
    if (url.pathname === "/v1/invoice_payments") return Response.json(list([]));
  };
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  const admin = await cases(account.id);
  const before = await admin.read();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(before.items).toContainEqual(
    expect.objectContaining({
      targetId: itemId,
      issue: "invoice_item_collection",
      evidence: expect.objectContaining({
        listedInvoiceId: firstInvoice,
        listedGeneration: before.generation,
        invoiceId: firstInvoice,
        invoiceStatus: "draft",
        invoiceContractId: fixture.invoiceParent,
        itemContractId: fixture.itemParent,
        amountPaid: 0,
        blockingInvoiceId: firstInvoice,
      }),
    }),
  );
  expect(before.items.find(({ targetId }) => targetId === itemId)?.evidence.status).toBeUndefined();
  reflected = true;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect((await admin.read()).requestedAtMs).toBe(before.requestedAtMs);
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});

test.each([false, true])(
  "明細の後続ページ取得まで対象外を確定しない %s",
  async (matchOnFirstPage) => {
    const account = await registered();
    const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
    stripe.invoiceCount = 0;
    let lastPage: "unavailable" | "contradiction" | "consistent" = "unavailable";
    const prefix = itemLine("il_first", outside, matchOnFirstPage ? itemId : "ii_other");
    stripe.sessionHandler = (url) => {
      if (url.pathname === "/v1/invoiceitems")
        return Response.json(list([item(itemId, firstInvoice)]));
      if (url.pathname === `/v1/invoiceitems/${itemId}`)
        return Response.json({ ...item(itemId, firstInvoice), parent: parent(outside) });
      if (url.pathname === `/v1/invoices/${firstInvoice}`)
        return Response.json({
          ...destination(firstInvoice, null),
          status: "draft",
          parent: parent(outside),
          lines: list([prefix], true),
        });
      if (url.pathname === `/v1/invoices/${firstInvoice}/lines`) {
        expect(url.searchParams.get("starting_after")).toBe(prefix.id);
        if (lastPage === "unavailable") return Response.json({}, { status: 503 });
        return Response.json(
          list([itemLine("il_later", lastPage === "consistent" ? outside : different)]),
        );
      }
      if (url.pathname === "/v1/invoice_payments") return Response.json(list([]));
    };
    await activeContract(account, contractId, Date.now());
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    const admin = await cases(account.id);
    expect(await status(accepted.receipt)).toBe("processing");
    expect((await admin.read()).items).toContainEqual(
      expect.objectContaining({
        targetId: itemId,
        issue: "invoice_item_unverified",
        evidence: expect.objectContaining({
          invoiceId: firstInvoice,
          invoiceContractId: outside,
          lineContractIds: null,
        }),
      }),
    );
    lastPage = "contradiction";
    await admin.refresh();
    expect(await status(accepted.receipt)).toBe("processing");
    lastPage = "consistent";
    await admin.refresh();
    expect(await status(accepted.receipt)).toBe("complete");
    expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
      `DELETE /v1/subscriptions/${contractId}`,
    ]);
  },
);

test("新しい行先と離脱未確認の旧行先を保持し、いずれも確認するまで完了しない", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
  stripe.invoiceCount = 0;
  const thirdInvoice = "in_third_destination";
  let latest = nextInvoice;
  let priorItem: string | null = itemId;
  let latestStatus = "draft";
  let latestCustomer = "cus_wrong_owner";
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems")
      return Response.json(list([item(itemId, firstInvoice)]));
    if (url.pathname === `/v1/invoiceitems/${itemId}`) {
      return Response.json({
        ...item(itemId, latest),
        pricing: { price_details: { price: "price_changed_on_retrieve" } },
      });
    }
    if (url.pathname === `/v1/invoices/${firstInvoice}`)
      return Response.json(destination(firstInvoice, priorItem));
    if (url.pathname === `/v1/invoices/${nextInvoice}`)
      return Response.json(destination(nextInvoice, null));
    if (url.pathname === `/v1/invoices/${thirdInvoice}`)
      return Response.json({
        ...destination(thirdInvoice, null),
        status: latestStatus,
        customer: latestCustomer,
      });
    if (url.pathname === "/v1/invoice_payments") {
      expect(url.searchParams.get("invoice")).not.toBe(
        latestCustomer !== customerId ? thirdInvoice : null,
      );
      return Response.json(list([]));
    }
  };
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  const admin = await cases(account.id);
  const row = async () => (await admin.read()).items.find(({ targetId }) => targetId === itemId);
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await row()).toMatchObject({
    evidence: { listedInvoiceId: firstInvoice, invoiceId: nextInvoice },
  });
  latest = thirdInvoice;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await row()).toMatchObject({
    issue: "invoice_item_destination",
    evidence: { invoiceId: thirdInvoice, invoiceIds: [firstInvoice, nextInvoice, thirdInvoice] },
  });
  latestCustomer = customerId;
  latestStatus = "void";
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await row()).toMatchObject({ evidence: { blockingInvoiceId: firstInvoice } });
  priorItem = null;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});

test("署名削除の後着で古い終端応答からの完了を拒み、同じ受付で現在の請求を追う", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
  stripe.invoiceCount = 0;
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let deleted = false;
  let firstRead = true;
  let priorItem: string | null = itemId;
  const candidate = item(itemId, firstInvoice);
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems") return Response.json(list(deleted ? [] : [candidate]));
    if (url.pathname === `/v1/invoiceitems/${itemId}`)
      return deleted
        ? Response.json(
            { error: { type: "invalid_request_error", code: "resource_missing" } },
            { status: 404 },
          )
        : Response.json(candidate);
    if (url.pathname === `/v1/invoices/${firstInvoice}`) {
      if (firstRead) {
        firstRead = false;
        reached.resolve();
        return release.promise.then(() => Response.json(destination(firstInvoice, itemId, true)));
      }
      return Response.json(destination(firstInvoice, priorItem));
    }
    if (url.pathname === "/v1/invoice_payments") return Response.json(list([]));
  };
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await reached.promise;
  const admin = await cases(account.id);
  const before = await admin.read();
  deleted = true;
  const notice = {
    id: "evt_item_current_old_generation",
    type: "invoiceitem.deleted",
    livemode: false,
    created: Math.floor(before.requestedAtMs / 1000) + 1,
    data: { object: candidate },
  };
  try {
    await completeEvent(notice);
    expect((await admin.read()).generation).toBe(before.generation + 1);
    await completeEvent(notice);
    expect((await admin.read()).generation).toBe(before.generation + 1);
  } finally {
    release.resolve();
    await accepted.settled();
  }
  expect(await status(accepted.receipt)).toBe("processing");
  expect((await admin.read()).items).toContainEqual(
    expect.objectContaining({
      targetId: itemId,
      evidence: expect.objectContaining({ status: "deleted", blockingInvoiceId: firstInvoice }),
    }),
  );
  priorItem = null;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect((await receiptTimes(account.id))?.requested_at_ms).toBe(before.requestedAtMs);
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});

test("現在の明細が欠けた void でも、未確定の元支払が終了するまで処理中", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
  stripe.invoiceCount = 0;
  const intentId = "pi_current_void";
  let intentStatus = "requires_capture";
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems")
      return Response.json(list([item(itemId, firstInvoice)]));
    if (url.pathname === `/v1/invoiceitems/${itemId}`)
      return Response.json({ ...item(itemId, firstInvoice), parent: parent(outside) });
    if (url.pathname === `/v1/invoices/${firstInvoice}`)
      return Response.json(destination(firstInvoice, null, true));
    if (url.pathname === "/v1/invoice_payments")
      return Response.json(
        list([
          {
            id: "inpay_current_void",
            object: "invoice_payment",
            status: "canceled",
            amount_paid: null,
            invoice: firstInvoice,
            livemode: false,
            currency: "jpy",
            payment: { type: "payment_intent", payment_intent: intentId },
            status_transitions: { paid_at: null },
          },
        ]),
      );
    if (url.pathname === `/v1/payment_intents/${intentId}`)
      return Response.json({
        id: intentId,
        object: "payment_intent",
        livemode: false,
        currency: "jpy",
        amount_received: 0,
        customer: customerId,
        latest_charge: null,
        status: intentStatus,
      });
  };
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  const admin = await cases(account.id);
  expect(await status(accepted.receipt)).toBe("processing");
  expect((await admin.read()).items).toContainEqual(
    expect.objectContaining({
      targetId: itemId,
      issue: "invoice_item_collection",
      evidence: expect.objectContaining({
        invoiceId: firstInvoice,
        invoiceStatus: "void",
        lineContractIds: [],
      }),
    }),
  );
  intentStatus = "canceled";
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});

test.each([false, true])(
  "元契約の請求と判明した後も一覧から消えた既知の配賦を照合する %s",
  async (moved) => {
    const account = await registered();
    const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
    stripe.invoiceCount = 0;
    const intentId = "pi_known_before_ownership";
    const payment = {
      id: "inpay_known_before_ownership",
      object: "invoice_payment",
      status: "canceled",
      amount_paid: null,
      invoice: firstInvoice,
      livemode: false,
      currency: "jpy",
      payment: { type: "payment_intent", payment_intent: intentId },
      status_transitions: { paid_at: null },
    };
    let belongs = false;
    let intentStatus = "processing";
    stripe.sessionHandler = (url) => {
      if (url.pathname === "/v1/invoiceitems")
        return Response.json(list([item(itemId, firstInvoice)]));
      if (url.pathname === `/v1/invoiceitems/${itemId}`)
        return Response.json({
          ...item(itemId, belongs && moved ? nextInvoice : firstInvoice),
          parent: belongs ? parent(contractId) : null,
        });
      if (url.pathname === `/v1/invoices/${firstInvoice}`)
        return Response.json({
          ...destination(firstInvoice, null, true),
          parent: belongs ? parent(contractId) : null,
          lines: list(belongs && !moved ? [itemLine("il_matched_owner", contractId)] : []),
        });
      if (url.pathname === `/v1/invoices/${nextInvoice}`)
        return Response.json(destination(nextInvoice, itemId, true));
      if (url.pathname === "/v1/invoice_payments")
        return Response.json(list(belongs ? [] : [payment]));
      if (url.pathname === `/v1/invoice_payments/${payment.id}`) return Response.json(payment);
      if (url.pathname === `/v1/payment_intents/${intentId}`)
        return Response.json({
          id: intentId,
          object: "payment_intent",
          livemode: false,
          currency: "jpy",
          amount_received: 0,
          customer: customerId,
          latest_charge: null,
          status: intentStatus,
        });
    };
    await activeContract(account, contractId, Date.now());
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    const admin = await cases(account.id);
    expect(await status(accepted.receipt)).toBe("processing");
    expect((await admin.read()).items).toContainEqual(
      expect.objectContaining({
        targetId: itemId,
        evidence: expect.objectContaining({
          paymentIdsByInvoice: { [firstInvoice]: [payment.id] },
        }),
      }),
    );
    belongs = true;
    await admin.refresh();
    expect(await status(accepted.receipt)).toBe("processing");
    expect(stripe.calls).toContain(`GET /v1/invoice_payments/${payment.id}`);
    expect((await admin.read()).items).toContainEqual(
      expect.objectContaining({
        targetId: payment.id,
        issue: "payment_pending",
      }),
    );
    intentStatus = "canceled";
    await admin.refresh();
    expect(await status(accepted.receipt)).toBe("complete");
    expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
      `DELETE /v1/subscriptions/${contractId}`,
    ]);
  },
);
