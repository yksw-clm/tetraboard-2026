import { expect, test } from "vitest";
import { readCheckoutSession } from "../src/adapters/payments/checkoutSessions";
import { queueCheckoutSession } from "../src/adapters/payments/paymentOperationReceipts";
import { connectSupporter } from "../src/adapters/payments/supporterAccess";
import {
  captureSupporterDeletion,
  completePaymentDeletionHandoff,
} from "../src/adapters/payments/supporterHandoff";
import {
  adminAccount,
  completeEvent,
  customerId,
  db,
  env,
  installStripe,
  invoice,
  line,
  list,
  markDeleted,
  priceId,
  stripeAccountId,
  stripeReconciliationHttp,
  subscription,
  verifiedPaymentReconciler,
  webRequest,
} from "./paymentFixtures";
import {
  activeContract,
  checkoutInput,
  fixtureEnv,
  offer,
  post,
  registered,
  stripeOperationFixture,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";

supporterOperationFixtures();

const reviewPath = "/api/admin/payments/purchase-review";

test("解放済みの申込に後着した完了を保留し、古い世代で新しい重複を閉じない", async () => {
  const account = await registered();
  const settings = fixtureEnv(account);
  const admin = await adminAccount();
  const attempt = crypto.randomUUID();
  const now = Date.now();
  const expiration = Math.floor(now / 1000) + 1000;
  await db
    .prepare(`INSERT INTO payment_checkout_attempts
    (id,account_id,correlator,confirmation_hash,offer_version,transfer_version,accepted_at_ms,origin,stripe_account_id,
      livemode,price_id,params_json,expires_at_ms,send_before_ms,first_sent_at_ms,holds_slot,state)
    VALUES (?,?,?,?,'sandbox-2026-12-03-v1','sandbox-stripe-2026-12-03-v1',?,?,?,0,?,'{}',?,?,?,0,'complete')`)
    .bind(
      attempt,
      account.id,
      account.ref,
      "a".repeat(64),
      now - 5000,
      env.APP_ORIGIN,
      stripeAccountId,
      priceId,
      expiration * 1000,
      now + 1000,
      now - 4000,
    )
    .run();
  for (const suffix of ["first", "late", "later"])
    await db
      .prepare(`INSERT INTO payment_subscriptions
      (subscription_id,account_id,stripe_customer_id,match_state,status,ended_at_ms,updated_at_ms)
      VALUES (?,?,?,'matched','canceled',?,?)`)
      .bind(`sub_${suffix}`, account.id, customerId, now - 500, now)
      .run();
  stripeOperationFixture((url) => {
    if (url.pathname.endsWith("/line_items"))
      return Response.json(list([{ id: "li_fixture", price: { id: priceId }, quantity: 1 }]));
    if (url.pathname === "/v1/invoices") return Response.json(list([]));
    const suffix = url.pathname.split("_").at(-1);
    if (url.pathname.startsWith("/v1/subscriptions/")) {
      const sub = subscription(`sub_${suffix}`, account.ref);
      return Response.json({
        ...sub,
        status: "canceled",
        ended_at: Math.floor(now / 1000),
        livemode: false,
        items: list([{ ...sub.items.data[0], quantity: 1 }]),
      });
    }
    return Response.json({
      id: `cs_test_${suffix}`,
      status: "complete",
      mode: "subscription",
      livemode: false,
      customer: customerId,
      subscription: `sub_${suffix}`,
      client_reference_id: account.ref,
      metadata: { tb_attempt: attempt },
      expires_at: expiration,
      consent: { terms_of_service: "accepted" },
    });
  });
  const connection = (await connectSupporter(settings))!;
  async function observe(suffix: string) {
    const id = `cs_test_${suffix}`;
    await queueCheckoutSession(db, id, stripeAccountId, false).run();
    expect(await readCheckoutSession(connection, id)).not.toBeNull();
  }
  const adminRequest = (path: string, body: object, headers = admin.headers) =>
    webRequest(
      reviewPath + path,
      { method: "POST", headers, body: JSON.stringify(body) },
      admin.adminEnv,
    ).response;
  const getReview = async () =>
    (await adminRequest("", { accountId: account.id })).json<{
      generation: number;
      evidence: unknown[];
    }>();
  await observe("first");
  const input = await checkoutInput(account, settings);
  await observe("late");
  expect((await offer(account, settings)).action).toBe("review");
  expect((await post(account, "checkout", input, settings)).status).toBe(409);
  const old = await getReview();
  expect(old.evidence).toHaveLength(2);
  await observe("late");
  expect((await getReview()).generation).toBe(old.generation);
  expect(
    (
      await adminRequest(
        "/resolve",
        { accountId: account.id, generation: old.generation, confirm: true },
        account.headers,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await adminRequest("/resolve", {
        accountId: account.id,
        generation: old.generation,
        confirm: true,
      })
    ).status,
  ).toBe(200);
  expect((await offer(account, settings)).action).toBe("confirm");
  await observe("later");
  expect(
    (
      await adminRequest("/resolve", {
        accountId: account.id,
        generation: old.generation,
        confirm: true,
      })
    ).status,
  ).toBe(409);
  expect((await offer(account, settings)).action).toBe("review");
});

test.each([true, false])(
  "退会済みの請求を同じ batch で引き渡し、別イベントや再取得で世代を重複計上しない known=%s",
  async (known) => {
    const account = await registered();
    const id = "sub_after_completed_withdrawal";
    const now = Math.floor(Date.now() / 1000);
    if (known) await activeContract(account, id, (now + 10000) * 1000);
    await markDeleted(account.id);
    if (known)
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
    if (known) expect(await completeFixtureWithdrawal(account.id, receipt!, 1)).toBe(true);
    const paid = [
      invoice("in_after_withdrawal_a", [line(id, now, now + 10000)]),
      invoice("in_after_withdrawal_b", [line(id, now + 10000, now + 20000)]),
    ];
    // The SDK permits unrelated lines that have no price details.
    paid[0].lines.data.push({
      ...line(id, now + 20000, now + 30000, { id: "il_no_price_details" }),
      pricing: { type: "price_details", unit_amount_decimal: null },
    });
    const hook = (name: string) =>
      completeEvent({
        id: name,
        type: "invoice.paid",
        livemode: false,
        data: {
          object: {
            id: "in_after_withdrawal_a",
            parent: { subscription_details: { subscription: id } },
          },
        },
      });
    const contract = subscription(id, account.ref);
    const handoff = () =>
      db
        .prepare(
          "SELECT requested_gen,completed_gen FROM payment_deletion_handoff WHERE account_id=?",
        )
        .bind(account.id)
        .first();
    stripeReconciliationHttp((url) =>
      url.pathname === "/v1/invoices"
        ? Response.json(list(paid), { status: 503 })
        : Response.json(contract),
    );
    const before = await handoff();
    await hook("evt_withdrawal_bad_history");
    expect(
      await db.prepare("SELECT invoice_id FROM payment_withdrawal_invoices").first(),
    ).toBeNull();
    expect(await handoff()).toEqual(before);
    installStripe({ [id]: contract }, { [id]: paid });
    if (known) await hook("evt_after_withdrawal_first");
    else {
      // 新しい環境では通知なしの全件照合で初めて所有者を解決できます。
      await (
        await verifiedPaymentReconciler()
      ).reconcileAllPayments({ phase: "stripe", after: null });
    }
    expect(
      (
        await db
          .prepare(`SELECT invoice_id,withdrawal_requested_at_ms,subscription_id FROM payment_withdrawal_invoices
    WHERE account_id=? ORDER BY invoice_id`)
          .bind(account.id)
          .all()
      ).results,
    ).toEqual(
      paid.map(({ id: invoiceId }) => ({
        invoice_id: invoiceId,
        withdrawal_requested_at_ms: receipt,
        subscription_id: id,
      })),
    );
    const generation = 3; // 初回の契約発見は、既知契約の引き渡しと同じ 1 世代を使う。
    expect(await completeFixtureWithdrawal(account.id, receipt!, generation - 1)).toBe(false);
    expect(await completeFixtureWithdrawal(account.id, receipt! + 1, generation)).toBe(false);
    expect(await completeFixtureWithdrawal(account.id, receipt!, generation)).toBe(true);
    await hook("evt_after_withdrawal_distinct");
    await hook("evt_after_withdrawal_distinct");
    expect(await handoff()).toEqual({ requested_gen: generation, completed_gen: generation });
    expect(
      await db
        .prepare(
          "SELECT match_state,member_until_ms FROM payment_subscriptions WHERE subscription_id=?",
        )
        .bind(id)
        .first(),
    ).toEqual({ match_state: "deleted_account", member_until_ms: null });
  },
);

test("本人の重複した支払いは追加申込を止め、管理導線を残す", async () => {
  const account = await registered();
  const settings = fixtureEnv(account);
  const first = "sub_overlap_first";
  const second = "sub_overlap_second";
  const now = Math.floor(Date.now() / 1000);
  await activeContract(account, first, (now + 10000) * 1000);
  await db
    .prepare("UPDATE payment_subscriptions SET first_paid_at_ms=? WHERE subscription_id=?")
    .bind((now - 100) * 1000, first)
    .run();
  const paid = invoice("in_other_overlap", [line(second, now - 50, now + 20000)]);
  installStripe({ [second]: subscription(second, account.ref) }, { [second]: [paid] });
  await completeEvent({
    id: "evt_paid_other",
    type: "invoice.paid",
    livemode: false,
    data: { object: { id: paid.id, parent: { subscription_details: { subscription: second } } } },
  });
  const current = await offer(account, settings);
  expect(current).toMatchObject({ action: "review", managementAvailable: true });
  expect(current.confirmationToken).toBeUndefined();
  expect(
    await db
      .prepare("SELECT kind FROM payment_purchase_review_evidence WHERE kind='duplicate_invoice'")
      .first(),
  ).toEqual({ kind: "duplicate_invoice" });
});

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
