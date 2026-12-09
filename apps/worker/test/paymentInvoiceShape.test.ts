import { expect, test } from "vitest";
import {
  captureSupporterDeletion,
  completePaymentDeletionHandoff,
} from "../src/adapters/payments/supporterHandoff";
import { maintainSupporterOperations } from "../src/adapters/payments/supporterRecovery";
import {
  completeEvent,
  db,
  env,
  invoice,
  line,
  list,
  markDeleted,
  paymentAccount,
  priceId,
  stripeReconciliationHttp,
  subscription,
  subscriptionEvent,
  subscriptionRow,
  supporterPath,
  verifiedPaymentReconciler,
  webRequest,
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

const id = "sub_invoice_parent";
const renewalId = "in_mixed_renewal";
const nowSeconds = () => Math.floor(Date.now() / 1000);

function oneOff(start: number, end: number, omit: boolean) {
  return {
    ...line(id, start, end, { id: "il_one_off", amount: 100 }),
    parent: {
      type: "invoice_item_details",
      ...(omit ? {} : { subscription_item_details: null }),
      invoice_item_details: {
        invoice_item: "ii_one_off",
        proration: false,
        subscription: id,
      },
    },
  };
}

function mixedRenewal(start: number, end: number, omit: boolean) {
  const recurring = line(id, start, end, { id: "il_renewal" });
  const data = [
    {
      ...recurring,
      parent: {
        type: "subscription_item_details",
        subscription_item_details: recurring.parent?.subscription_item_details,
        ...(omit ? {} : { invoice_item_details: null }),
      },
    },
    oneOff(start, end + 10000, omit),
  ];
  return {
    ...invoice(renewalId, [recurring]),
    amount_paid: 580,
    parent: {
      type: "subscription_details",
      subscription_details: { subscription: omit ? id : { id } },
      ...(omit ? {} : { quote_details: null }),
    },
    lines: list(data),
  };
}

function paidWebhook(eventId: string) {
  return completeEvent({
    id: eventId,
    type: "invoice.paid",
    livemode: false,
    data: {
      object: {
        id: renewalId,
        parent: { type: "subscription_details", subscription_details: { subscription: id } },
      },
    },
  });
}

async function reconcileKnown() {
  return (await verifiedPaymentReconciler()).reconcileAllPayments({ phase: "known", after: null });
}

test.each([true, false])(
  "単発と定期の混在請求を明細の次ページまで照合し、定期分だけ支払済期限を延長する omit=%s",
  async (omit) => {
    const account = await paymentAccount();
    const start = nowSeconds() - 100;
    const end = start + 1000;
    const contract = {
      ...subscription(id, account.ref),
      cancel_at_period_end: true,
      items: list([
        {
          id: "si_fixture",
          price: { id: priceId },
          current_period_end: end + 2000,
          quantity: null,
        },
      ]),
    };
    const first = {
      ...invoice("in_initial", [line(id, start, end)]),
      billing_reason: "subscription_create",
    };
    const mixed = mixedRenewal(end, end + 2000, omit);
    const [recurring, standalone] = mixed.lines.data;
    let renew = false;
    let continued = 0;
    stripeReconciliationHttp((url) => {
      if (url.pathname === "/v1/invoices")
        return Response.json(
          list(renew ? [{ ...mixed, lines: list([standalone], true) }, first] : [first]),
        );
      if (url.pathname === `/v1/invoices/${renewalId}/lines`) {
        expect(url.searchParams.get("starting_after")).toBe(standalone.id);
        continued++;
        const details = recurring.parent.subscription_item_details;
        return Response.json(
          list([
            omit
              ? {
                  ...recurring,
                  parent: {
                    ...recurring.parent,
                    subscription_item_details: { ...details, invoice_item: undefined },
                  },
                }
              : recurring,
          ]),
        );
      }
      expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
      return Response.json(contract);
    });
    const read = async () =>
      (await webRequest(supporterPath, { headers: { Cookie: account.cookie } }).response).json();
    await completeEvent(subscriptionEvent("evt_initial", id));
    expect(await read()).toMatchObject({ active: true, until: new Date(end * 1000).toISOString() });
    renew = true;
    await paidWebhook("evt_renew");
    expect(continued).toBe(1);
    expect(await read()).toMatchObject({
      active: true,
      until: new Date((end + 2000) * 1000).toISOString(),
    });
  },
);

test.each([true, false])(
  "期間末解約後の混在請求を同じ調査に記録し、通知の再送と再走査でも1件に保つ omit=%s",
  async (omit) => {
    const account = await registered();
    const at = nowSeconds();
    await activeContract(account, id, (at + 1000) * 1000);
    const base = subscription(id, account.ref);
    const mixed = mixedRenewal(at - 100, at + 2000, omit);
    let scheduled = false;
    let renew = false;
    let unfilteredReads = 0;
    stripeOperationFixture((url, init) => {
      const current = () => ({
        ...base,
        cancel_at_period_end: scheduled,
        items: list([{ ...base.items.data[0], quantity: 1 }]),
      });
      if (url.pathname === "/v1/subscriptions") return Response.json(list([current()]));
      if (url.pathname === `/v1/subscriptions/${id}`) {
        if (init?.method === "POST") scheduled = true;
        return Response.json(current());
      }
      if (url.pathname === "/v1/checkout/sessions") return Response.json(list([]));
      expect(url.pathname).toBe("/v1/invoices");
      if (!url.searchParams.has("status")) unfilteredReads++;
      return Response.json(list(renew ? [mixed] : []));
    });
    const view = await management(account);
    expect(
      (await post(account, "cancel", { confirmationToken: view.confirmationToken })).status,
    ).toBe(200);
    expect(scheduled).toBe(true);
    await db
      .prepare(
        "UPDATE payment_cancellation_requests SET accepted_at_ms=?,renewal_gen=renewal_gen+1,renewal_checked_at_ms=NULL,next_attempt_at_ms=0",
      )
      .bind((at - 200) * 1000)
      .run();
    renew = true;
    await maintainSupporterOperations(env);
    expect(unfilteredReads).toBe(2);
    const records = () => db.prepare("SELECT invoice_id FROM payment_cancellation_renewals").all();
    expect((await records()).results).toEqual([{ invoice_id: renewalId }]);
    await paidWebhook("evt_renewal_after_cancel");
    await paidWebhook("evt_renewal_after_cancel");
    expect((await reconcileKnown()).failed).toBe(0);
    expect((await records()).results).toEqual([{ invoice_id: renewalId }]);
  },
);

test.each([true, false])(
  "混在請求を完了済みの元の退会受付に結び付けて要求世代を一度だけ進める omit=%s",
  async (omit) => {
    const account = await registered();
    const at = nowSeconds();
    await activeContract(account, id, (at + 1000) * 1000);
    await markDeleted(account.id);
    await db.batch(
      captureSupporterDeletion(
        db,
        { accountId: account.id, batchReceipt: `receipt-${account.id}` },
        Date.now(),
      ),
    );
    const receipt = await db
      .prepare("SELECT requested_at_ms FROM deleted_accounts WHERE id=?")
      .bind(account.id)
      .first<number>("requested_at_ms");
    expect(await completeFixtureWithdrawal(account.id, receipt!, 1)).toBe(true);
    const mixed = {
      ...mixedRenewal(at + 1, at + 2000, omit),
      status_transitions: { finalized_at: at, paid_at: at + 1 },
    };
    stripeReconciliationHttp((url) =>
      url.pathname === "/v1/invoices"
        ? Response.json(list([mixed]))
        : Response.json(subscription(id, account.ref)),
    );
    const handoff = () =>
      db
        .prepare(
          "SELECT requested_gen,completed_gen FROM payment_deletion_handoff WHERE account_id=?",
        )
        .bind(account.id)
        .first();
    await paidWebhook("evt_renewal_after_withdrawal");
    expect(await handoff()).toEqual({ requested_gen: 2, completed_gen: 1 });
    await paidWebhook("evt_renewal_after_withdrawal");
    await paidWebhook("evt_distinct_after_withdrawal");
    expect((await reconcileKnown()).failed).toBe(0);
    expect(await handoff()).toEqual({ requested_gen: 2, completed_gen: 1 });
    expect(
      (
        await db
          .prepare(`SELECT invoice_id,withdrawal_requested_at_ms
      FROM payment_withdrawal_invoices WHERE account_id=?`)
          .bind(account.id)
          .all()
      ).results,
    ).toEqual([{ invoice_id: renewalId, withdrawal_requested_at_ms: receipt }]);
    expect(await subscriptionRow(id)).toMatchObject({
      match_state: "deleted_account",
      member_until_ms: null,
    });
  },
);

test("単発・別契約・別価格・日割りの明細と見積由来の請求は支払済期限を延長しない", async () => {
  const account = await paymentAccount();
  const start = nowSeconds() - 100;
  const end = start + 1000;
  const initial = invoice("in_initial", [line(id, start, end)]);
  const ordinary = line(id, end, end + 10000);
  const standalone = oneOff(end, end + 10000, true);
  const nonRecurring = {
    ...standalone,
    parent: {
      ...standalone.parent,
      subscription_item_details: ordinary.parent?.subscription_item_details,
    },
  };
  const quote = {
    ...invoice("in_quote", [ordinary]),
    parent: {
      type: "quote_details",
      quote_details: { quote: "qt_fixture" },
      subscription_details: { subscription: id },
    },
  };
  const quoteWithoutSubscription = {
    ...quote,
    id: "in_quote_without_subscription",
    parent: { type: "quote_details", quote_details: { quote: "qt_fixture" } },
  };
  const otherInvoice = {
    ...invoice("in_other_contract", [ordinary]),
    parent: { type: "subscription_details", subscription_details: { subscription: "sub_other" } },
  };
  const actualContract = {
    ...invoice(renewalId, [ordinary]),
    lines: list([
      nonRecurring,
      line("sub_other", end, end + 10000, { id: "il_other_contract" }),
      line(id, end, end + 10000, { id: "il_other_price", price: "price_other" }),
      line(id, end, end + 10000, { id: "il_proration", proration: true }),
    ]),
  };
  let renew = false;
  stripeReconciliationHttp((url) =>
    url.pathname === "/v1/invoices"
      ? Response.json(
          list(
            renew
              ? [quote, quoteWithoutSubscription, otherInvoice, actualContract, initial]
              : [initial],
          ),
        )
      : Response.json(subscription(id, account.ref)),
  );
  await completeEvent(subscriptionEvent("evt_initial", id));
  renew = true;
  await paidWebhook("evt_irrelevant_lines");
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 2,
    reconciled_gen: 2,
    paid_through_ms: end * 1000,
    last_error: null,
  });
});

test.each(["invoice_parent", "line_parent", "line_subscription", "price", "http"] as const)(
  "選択された枝の破損やHTTP障害を確定せず、正常応答で同じ契約を再照合する %s",
  async (fault) => {
    const account = await paymentAccount();
    const start = nowSeconds() - 100;
    const end = start + 1000;
    const initial = invoice("in_initial", [line(id, start, end)]);
    const renewal = mixedRenewal(end, end + 2000, true);
    const [recurring, standalone] = renewal.lines.data;
    const broken = {
      invoice_parent: { ...renewal, parent: { type: "subscription_details", quote_details: null } },
      line_parent: {
        ...renewal,
        lines: list([recurring, { ...standalone, parent: { type: "invoice_item_details" } }]),
      },
      line_subscription: {
        ...renewal,
        lines: list([
          {
            ...recurring,
            parent: {
              ...recurring.parent,
              subscription_item_details: {
                ...recurring.parent?.subscription_item_details,
                subscription: { id },
              },
            },
          },
          standalone,
        ]),
      },
      price: {
        ...renewal,
        lines: list([
          standalone,
          { ...recurring, pricing: { type: "price_details", price_details: {} } },
        ]),
      },
      http: renewal,
    };
    let stage: "initial" | "failure" | "healthy" = "initial";
    stripeReconciliationHttp((url) => {
      if (url.pathname !== "/v1/invoices") return Response.json(subscription(id, account.ref));
      if (stage === "initial") return Response.json(list([initial]));
      if (stage === "failure")
        return Response.json(list([broken[fault], initial]), {
          status: fault === "http" ? 503 : 200,
        });
      return Response.json(list([renewal, initial]));
    });
    await completeEvent(subscriptionEvent("evt_initial", id));
    stage = "failure";
    await paidWebhook("evt_renewal_broken");
    expect(await subscriptionRow(id)).toMatchObject({
      requested_gen: 2,
      reconciled_gen: 1,
      paid_through_ms: end * 1000,
      last_error: "other",
    });
    stage = "healthy";
    await db
      .prepare("UPDATE payment_subscriptions SET next_attempt_at_ms=0 WHERE subscription_id=?")
      .bind(id)
      .run();
    expect((await (await verifiedPaymentReconciler()).reconcileSubscription(id)).failed).toBe(
      false,
    );
    expect(await subscriptionRow(id)).toMatchObject({
      requested_gen: 2,
      reconciled_gen: 2,
      paid_through_ms: (end + 2000) * 1000,
      last_error: null,
    });
  },
);

async function completeFixtureWithdrawal(
  accountId: string,
  requestedAtMs: number,
  generation: number,
) {
  const token = crypto.randomUUID();
  await db
    .prepare(
      "UPDATE payment_deletion_handoff SET lease_token=?, lease_until_ms=? WHERE account_id=?",
    )
    .bind(token, Date.now() + 60_000, accountId)
    .run();
  return completePaymentDeletionHandoff(db, accountId, requestedAtMs, generation, token, "1");
}
