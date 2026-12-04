import { expect, test } from "vitest";
import {
  adminAccount,
  completeEvent,
  customerId,
  invoice,
  line,
  list,
  priceId,
  webRequest,
} from "./paymentFixtures";
import {
  activeContract,
  registered,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";
import {
  acceptWithdrawal,
  chargeId,
  contractId,
  currentSec,
  invoiceId,
  paymentId,
  receiptTimes,
  status,
  stripeWithdrawal,
  tryDueWork,
} from "./withdrawalFixtures";

supporterOperationFixtures();

async function withdrawalAdmin(accountId: string) {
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
    send,
    async read() {
      return (await send("", { accountId }).response).json<{
        requestedAtMs: number;
        generation: number;
        items: {
          targetId: string;
          parentId: string | null;
          issue: string | null;
          evidence: Record<string, unknown>;
        }[];
      }>();
    },
  };
}

test.each(["attached_before", "manual_capture", "inconsistent"] as const)(
  "カード回収と配賦の前後関係を証明できないときは運営判断を待つ %s",
  async (scenario) => {
    const account = await registered();
    const time = currentSec() + 40;
    const stripe = stripeWithdrawal(account.ref, time);
    stripe.attachedExisting = scenario === "attached_before";
    stripe.captureMethod = scenario === "manual_capture" ? "manual" : "automatic_async";
    stripe.chargeCreatedAt = scenario === "inconsistent" ? time + 1 : currentSec() - 30;
    await activeContract(account, contractId, Date.now());
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    expect(await status(accepted.receipt)).toBe("processing");
    expect(stripe.refundPosts).toEqual([]);
    const admin = await withdrawalAdmin(account.id);
    const { generation, requestedAtMs, items } = await admin.read();
    expect(items).toContainEqual(
      expect.objectContaining({
        targetId: paymentId,
        issue: scenario === "inconsistent" ? "payment_time_conflict" : "payment_time_unknown",
        evidence: expect.objectContaining({
          paidAtMs: time * 1000,
          captureNotBeforeMs: stripe.chargeCreatedAt * 1000,
        }),
      }),
    );
    if (scenario === "inconsistent") return;
    const decision = scenario === "attached_before" ? "before" : "after";
    const review = admin.send("/resolve", {
      accountId: account.id,
      requestedAtMs,
      generation,
      paymentId,
      amount: 480,
      currency: "jpy",
      chargeId,
      paidAtMs: time * 1000,
      captureNotBeforeMs: stripe.chargeCreatedAt * 1000,
      decision,
      evidenceRef: "stripe-case/capture",
      confirm: true,
    });
    expect((await review.response).status).toBe(202);
    await review.settled();
    expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual(
      decision === "before" ? [] : [480],
    );
    expect(await status(accepted.receipt)).toBe("complete");
  },
);

test.each(["open", "uncollectible", "void"] as const)(
  "回収停止後の未収請求 %s は運営の個別処理と Stripe 上の終端後に完了する",
  async (initialStatus) => {
    const account = await registered();
    const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
    stripe.invoiceStatus = initialStatus;
    stripe.paymentStatus = initialStatus === "void" ? "canceled" : "open";
    stripe.intentStatus = "requires_payment_method";
    await activeContract(account, contractId, Date.now());
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    expect(stripe.contract).toBe("canceled");
    expect(await status(accepted.receipt)).toBe("processing");
    const admin = await withdrawalAdmin(account.id);
    const read = await admin.read();
    if (initialStatus !== "void")
      expect(read.items).toContainEqual(
        expect.objectContaining({
          targetId: invoiceId,
          parentId: contractId,
          issue: "invoice_collection",
        }),
      );
    expect(read.items).toContainEqual(
      expect.objectContaining({
        targetId: paymentId,
        parentId: invoiceId,
        issue: "payment_pending",
      }),
    );
    stripe.invoiceStatus = "void";
    stripe.paymentStatus = "canceled";
    stripe.intentStatus = "processing";
    const payload = {
      accountId: account.id,
      requestedAtMs: read.requestedAtMs,
      generation: read.generation,
      confirm: true,
    };
    const retry = admin.send("/reconcile", payload);
    expect((await retry.response).status).toBe(202);
    await retry.settled();
    expect((await admin.send("/reconcile", payload).response).status).toBe(409);
    expect(await status(accepted.receipt)).toBe("processing");
    stripe.intentStatus = "requires_capture";
    await tryDueWork();
    expect(await status(accepted.receipt)).toBe("processing");
    stripe.intentStatus = "succeeded";
    await tryDueWork();
    expect(await status(accepted.receipt)).toBe("processing");
    expect((await admin.read()).items).toContainEqual(
      expect.objectContaining({
        targetId: paymentId,
        issue: "payment_unallocated",
      }),
    );
    stripe.intentStatus = "canceled";
    await tryDueWork();
    expect(await status(accepted.receipt)).toBe("complete");
    expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
      `DELETE /v1/subscriptions/${contractId}`,
    ]);
  },
);

test.each([false, true])(
  "別請求へ移った項目の帰属と終端を再取得する（初回走査前 %s）",
  async (movedFirst) => {
    const account = await registered();
    const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
    stripe.invoiceCount = 0;
    const itemId = "ii_withdrawal_fixture";
    const dest = "in_destination";
    let attached = movedFirst;
    let destinationCustomer = "cus_someone_else";
    let invoiceState = "open";
    let invoicePayStatus = "open";
    let destinationIntent = "processing";
    const item = () => ({
      id: itemId,
      object: "invoiceitem",
      amount: 480,
      invoice: attached ? dest : null,
      customer: customerId,
      livemode: false,
      parent: { type: "subscription_details", subscription_details: { subscription: contractId } },
    });
    stripe.sessionHandler = (url) => {
      if (url.pathname === "/v1/invoiceitems") return Response.json(list([item()]));
      if (url.pathname === `/v1/invoiceitems/${itemId}`) return Response.json(item());
      if (url.pathname === `/v1/invoices/${dest}`)
        return Response.json({
          ...invoice(dest, []),
          parent: null,
          status: invoiceState,
          currency: "jpy",
          auto_advance: false,
          amount_paid: 0,
          customer: destinationCustomer,
          lines: list([
            {
              ...line(contractId, 1, 10, { price: priceId }),
              parent: {
                type: "invoice_item_details",
                invoice_item_details: {
                  invoice_item: itemId,
                  subscription: null,
                  proration: false,
                },
              },
            },
          ]),
        });
      if (url.pathname === "/v1/payment_intents/pi_item_destination")
        return Response.json({
          id: "pi_item_destination",
          object: "payment_intent",
          livemode: false,
          currency: "jpy",
          amount_received: 0,
          customer: customerId,
          latest_charge: null,
          status: destinationIntent,
        });
      if (url.pathname === "/v1/invoice_payments" && url.searchParams.get("invoice") === dest)
        return Response.json(
          list([
            {
              id: "inpay_destination",
              object: "invoice_payment",
              invoice: dest,
              livemode: false,
              currency: "jpy",
              amount_paid: null,
              status: invoicePayStatus,
              payment: { type: "payment_intent", payment_intent: "pi_item_destination" },
              status_transitions: { paid_at: null },
            },
          ]),
        );
    };
    await activeContract(account, contractId, Date.now());
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    expect(await status(accepted.receipt)).toBe("processing");
    const admin = await withdrawalAdmin(account.id);
    const issue = async () =>
      (await admin.read()).items.find(({ targetId }) => targetId === itemId);
    expect((await issue())?.issue).toBe(
      movedFirst ? "invoice_item_destination" : "invoice_item_pending",
    );
    attached = true;
    destinationCustomer = customerId;
    await tryDueWork();
    expect(await issue()).toMatchObject({
      issue: "invoice_item_collection",
      evidence: { invoiceId: dest },
    });
    invoiceState = "void";
    await tryDueWork();
    expect(await status(accepted.receipt)).toBe("processing");
    invoicePayStatus = "canceled";
    await tryDueWork();
    expect(await status(accepted.receipt)).toBe("processing");
    destinationIntent = "canceled";
    await tryDueWork();
    expect(await status(accepted.receipt)).toBe("complete");
    expect(stripe.refundPosts).toEqual([]);
  },
);

test("一覧消失と 404 だけでは項目を閉じず、正しい対象の署名削除証跡を照合する", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
  stripe.invoiceCount = 0;
  const id = "ii_deleted_fixture";
  let deleted = false;
  const item = {
    id,
    object: "invoiceitem",
    amount: 480,
    invoice: null,
    customer: customerId,
    livemode: false,
    parent: { type: "subscription_details", subscription_details: { subscription: contractId } },
  };
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems") return Response.json(list(deleted ? [] : [item]));
    if (url.pathname === `/v1/invoiceitems/${id}`)
      return deleted
        ? Response.json(
            { error: { type: "invalid_request_error", code: "resource_missing" } },
            { status: 404 },
          )
        : Response.json(item);
  };
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  deleted = true;
  await tryDueWork();
  expect(await status(accepted.receipt)).toBe("processing");
  const receipt = (await receiptTimes(account.id))!;
  await completeEvent({
    id: "evt_withdrawal_item_deleted",
    livemode: false,
    type: "invoiceitem.deleted",
    created: Math.floor(receipt.requested_at_ms / 1000) + 1,
    data: { object: item },
  });
  await tryDueWork();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(stripe.refundPosts).toEqual([]);
});

test("契約の draft は見つからなくなっても停止照合を閉じない", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() - 40);
  stripe.invoiceStatus = "draft";
  stripe.paymentStatus = "canceled";
  stripe.intentStatus = "canceled";
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  expect(await status(accepted.receipt)).toBe("processing");
  stripe.invoiceCount = 0;
  stripe.sessionHandler = (url) => {
    if (url.pathname === `/v1/invoices/${invoiceId}`)
      return Response.json(
        { error: { type: "invalid_request_error", code: "resource_missing" } },
        { status: 404 },
      );
  };
  await tryDueWork();
  expect(await status(accepted.receipt)).toBe("processing");
  const receipt = (await receiptTimes(account.id))!;
  await completeEvent({
    id: "evt_withdrawal_draft_deleted",
    livemode: false,
    type: "invoice.deleted",
    created: Math.floor(receipt.requested_at_ms / 1000) + 1,
    data: {
      object: {
        id: invoiceId,
        object: "invoice",
        status: "draft",
        amount_paid: 0,
        livemode: false,
        customer: customerId,
        parent: {
          type: "subscription_details",
          subscription_details: { subscription: contractId },
        },
      },
    },
  });
  await tryDueWork();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(stripe.refundPosts).toEqual([]);
});
