import { expect, test } from "vitest";
import { completeEvent, customerId, invoice, line, list } from "./paymentFixtures";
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
  invoiceId,
  status,
  stripeWithdrawal,
} from "./withdrawalFixtures";

supporterOperationFixtures();

const outside = "sub_invoice_destination";
const invoiceParent = (subscription: string) => ({
  type: "subscription_details",
  subscription_details: { subscription },
});

function subscriptionLine(
  subscription: string | null,
  time: number,
  { id = "il_recurring", reference = itemId as string | null } = {},
) {
  const recurring = line(contractId, time - 20, time + 300, { id });
  return {
    ...recurring,
    parent: {
      ...recurring.parent!,
      subscription_item_details: {
        ...recurring.parent!.subscription_item_details!,
        invoice_item: reference,
        subscription,
      },
    },
  };
}

function itemLine(id: string, subscription: string | null, reference = itemId) {
  return {
    ...line(contractId, 1, 10, { id }),
    parent: {
      type: "invoice_item_details",
      invoice_item_details: { invoice_item: reference, subscription, proration: false },
    },
  };
}

test.each([false, true])(
  "項目 ID 付きの元契約明細は、受付前の入金または受付後の返金を確認して完了する %s",
  async (after) => {
    const account = await registered();
    const at = currentSec() + (after ? 40 : -40);
    const stripe = stripeWithdrawal(account.ref, at);
    const relatedItem = { ...item(itemId, invoiceId), parent: invoiceParent(contractId) };
    const paidInvoice = {
      ...invoice(invoiceId, [subscriptionLine(contractId, at)]),
      currency: "jpy",
      auto_advance: false,
      amount_paid: 480,
      status_transitions: { finalized_at: at - 20, paid_at: at },
    };
    stripe.sessionHandler = (url) => {
      if (url.pathname === "/v1/invoiceitems") return Response.json(list([relatedItem]));
      if (url.pathname === `/v1/invoiceitems/${itemId}`) return Response.json(relatedItem);
      if (url.pathname === "/v1/invoices") return Response.json(list([paidInvoice]));
      if (url.pathname === `/v1/invoices/${invoiceId}`) return Response.json(paidInvoice);
    };
    await activeContract(account, contractId, Date.now());
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    const admin = await cases(account.id);
    const first = await admin.read();
    expect(await status(accepted.receipt)).toBe("complete");
    expect(first.items).toEqual([]);
    expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual(after ? [480] : []);
    await admin.refresh();
    expect(await status(accepted.receipt)).toBe("complete");
    expect((await admin.read()).requestedAtMs).toBe(first.requestedAtMs);
    expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
      `DELETE /v1/subscriptions/${contractId}`,
      ...(after ? ["POST /v1/refunds"] : []),
    ]);
  },
);

test("契約明細に参照が残る旧 open は支払0円でも、離脱を確認するまで処理中", async () => {
  const account = await registered();
  const at = currentSec() - 40;
  const stripe = stripeWithdrawal(account.ref, at);
  stripe.invoiceCount = 0;
  let detached = false;
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems")
      return Response.json(list([item(itemId, firstInvoice)]));
    if (url.pathname === `/v1/invoiceitems/${itemId}`)
      return Response.json(item(itemId, nextInvoice));
    if (url.pathname === `/v1/invoices/${firstInvoice}`)
      return Response.json({
        ...destination(firstInvoice, null),
        customer: customerId,
        parent: invoiceParent(outside),
        lines: list([subscriptionLine(outside, at, { reference: detached ? null : itemId })]),
      });
    if (url.pathname === `/v1/invoices/${nextInvoice}`)
      return Response.json(destination(nextInvoice, itemId, true));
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
      issue: "invoice_item_collection",
      evidence: expect.objectContaining({
        listedInvoiceId: firstInvoice,
        invoiceId: nextInvoice,
        blockingInvoiceId: firstInvoice,
      }),
    }),
  );
  detached = true;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});

test("複数ページの両形式をタグで選び、同じ項目の帰属がそろうまで現在の draft を保留する", async () => {
  const account = await registered();
  const at = currentSec() - 40;
  const stripe = stripeWithdrawal(account.ref, at);
  stripe.invoiceCount = 0;
  const excluded = { ...item(itemId, firstInvoice), parent: invoiceParent(outside) };
  const first = itemLine("il_first_page", outside);
  const unrelated = itemLine("il_unrelated", "sub_unrelated", "ii_unrelated");
  let lastSubscription: string | null = "sub_conflicting";
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems")
      return Response.json(list([item(itemId, firstInvoice)]));
    if (url.pathname === `/v1/invoiceitems/${itemId}`) return Response.json(excluded);
    if (url.pathname === `/v1/invoices/${firstInvoice}`)
      return Response.json({
        ...destination(firstInvoice, null),
        status: "draft",
        parent: invoiceParent(outside),
        lines: list(
          [
            {
              ...first,
              parent: {
                ...first.parent,
                subscription_item_details: { invoice_item: itemId, subscription: "sub_ignored" },
              },
            },
          ],
          true,
        ),
      });
    if (url.pathname === `/v1/invoices/${firstInvoice}/lines`) {
      expect(url.searchParams.get("starting_after")).toBe(first.id);
      const selected = subscriptionLine(lastSubscription, at);
      return Response.json(
        list([
          {
            ...selected,
            parent: { ...selected.parent, invoice_item_details: first.parent.invoice_item_details },
          },
          {
            ...unrelated,
            parent: {
              ...unrelated.parent,
              subscription_item_details: selected.parent.subscription_item_details,
            },
          },
        ]),
      );
    }
    if (url.pathname === "/v1/invoice_payments") return Response.json(list([]));
  };
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  const admin = await cases(account.id);
  const row = async () => (await admin.read()).items.find(({ targetId }) => targetId === itemId);
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await row()).toMatchObject({
    issue: "invoice_item_collection",
    evidence: { invoiceId: firstInvoice, lineContractIds: [outside, "sub_conflicting"] },
  });
  lastSubscription = null;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await row()).toMatchObject({ evidence: { lineContractIds: [outside, null] } });
  lastSubscription = outside;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});

test.each([
  {
    label: "契約明細の項目参照が欠損",
    branch: "subscription_item_details",
    reference: undefined,
    subscription: outside,
  },
  {
    label: "契約明細の項目参照が型違い",
    branch: "subscription_item_details",
    reference: { id: "ii_unrelated" },
    subscription: outside,
  },
  {
    label: "契約明細の項目参照が別リソース",
    branch: "subscription_item_details",
    reference: "pi_unrelated",
    subscription: outside,
  },
  {
    label: "契約明細の契約参照が欠損",
    branch: "subscription_item_details",
    reference: itemId,
    subscription: undefined,
  },
  {
    label: "単発明細の項目参照が不正な null",
    branch: "invoice_item_details",
    reference: null,
    subscription: outside,
  },
  {
    label: "選択された契約明細の構造が欠損",
    branch: "subscription_item_details",
    reference: "ii_other",
    subscription: outside,
    omitDetails: true,
  },
])("旧 open の未確認の後続ページを離脱扱いしない $label", async (fault) => {
  const account = await registered();
  const at = currentSec() - 40;
  const stripe = stripeWithdrawal(account.ref, at);
  stripe.invoiceCount = 0;
  const first = subscriptionLine(null, at, { id: "il_first_page", reference: null });
  let repaired = false;
  stripe.sessionHandler = (url) => {
    if (url.pathname === "/v1/invoiceitems")
      return Response.json(list([item(itemId, firstInvoice)]));
    if (url.pathname === `/v1/invoiceitems/${itemId}`)
      return Response.json(item(itemId, nextInvoice));
    if (url.pathname === `/v1/invoices/${firstInvoice}`)
      return Response.json({ ...destination(firstInvoice, null), lines: list([first], true) });
    if (url.pathname === `/v1/invoices/${firstInvoice}/lines`) {
      expect(url.searchParams.get("starting_after")).toBe(first.id);
      const different = itemLine("il_other_item", outside, "ii_other");
      if (repaired)
        return Response.json(list([different, { ...different, id: "il_no_parent", parent: null }]));
      return Response.json(
        list([
          {
            ...different,
            parent: {
              type: fault.branch,
              [fault.branch]: fault.omitDetails
                ? undefined
                : {
                    invoice_item: fault.reference,
                    subscription: fault.subscription,
                    proration: false,
                    subscription_item: "si_other",
                  },
            },
          },
        ]),
      );
    }
    if (url.pathname === `/v1/invoices/${nextInvoice}`)
      return Response.json(destination(nextInvoice, itemId, true));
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
        invoiceId: nextInvoice,
        blockingInvoiceId: firstInvoice,
        invoiceIds: [firstInvoice, nextInvoice],
      }),
    }),
  );
  repaired = true;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});

test("署名削除の新世代も旧請求の契約明細を追い、古い終端応答で完了しない", async () => {
  const account = await registered();
  const at = currentSec() - 40;
  const stripe = stripeWithdrawal(account.ref, at);
  stripe.invoiceCount = 0;
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const candidate = item(itemId, firstInvoice);
  let deleted = false;
  let detached = false;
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
      if (!deleted) {
        reached.resolve();
        return release.promise.then(() => Response.json(destination(firstInvoice, null, true)));
      }
      const detail = subscriptionLine(outside, at, { reference: detached ? null : itemId });
      return Response.json({
        ...destination(firstInvoice, null),
        parent: invoiceParent(outside),
        lines: list([detail]),
      });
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
    id: "evt_item_reference_changed_generation",
    type: "invoiceitem.deleted",
    livemode: false,
    created: Math.floor(before.requestedAtMs / 1000) + 1,
    data: { object: candidate },
  };
  try {
    await completeEvent(notice);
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
      issue: "invoice_item_collection",
      evidence: expect.objectContaining({ status: "deleted", blockingInvoiceId: firstInvoice }),
    }),
  );
  detached = true;
  await admin.refresh();
  expect(await status(accepted.receipt)).toBe("complete");
  expect((await admin.read()).requestedAtMs).toBe(before.requestedAtMs);
  expect(stripe.calls.filter((call) => /^(POST|DELETE)/.test(call))).toEqual([
    `DELETE /v1/subscriptions/${contractId}`,
  ]);
});
