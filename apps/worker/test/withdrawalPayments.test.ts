import {
  acceptWithdrawal,
  chargeId,
  contractId,
  currentSec,
  paymentId,
  receiptTimes,
  status,
  stripeWithdrawal,
  tryDueWork,
} from "./withdrawalFixtures";
import { expect, test } from "vitest";
import { connectSupporter } from "../src/adapters/payments/supporterAccess";
import { reconcileSupporterRecovery } from "../src/adapters/payments/supporterRecovery";
import { completePaymentDeletionHandoff } from "../src/adapters/payments/supporterHandoff";
import {
  adminAccount,
  completeEvent,
  customerId,
  db,
  env,
  list,
  priceId,
  stripeAccountId,
  subscription,
  webRequest,
} from "./paymentFixtures";
import {
  activeContract,
  checkoutInput,
  fixtureEnv,
  post,
  registered,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";

supporterOperationFixtures();

test("202 の直後に旧価格の期間末予約を即時停止し、受付前の入金を返金せず、既存の削除も完了する", async () => {
  const account = await registered();
  const time = currentSec() - 40;
  const oldPrice = "price_historic_withdrawal";
  await activeContract(account, contractId, time * 1000);
  await db
    .prepare("UPDATE payment_subscriptions SET reconciled_price_id=? WHERE subscription_id=?")
    .bind(oldPrice, contractId)
    .run();
  const stripe = stripeWithdrawal(account.ref, time, { price: oldPrice });
  const before = Date.now();
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  const times = await receiptTimes(account.id);
  expect(times?.requested_at_ms).toBeGreaterThanOrEqual(before);
  expect(times?.requested_at_ms).toBeLessThanOrEqual(Date.now());
  expect(times?.completed_at_ms).not.toBeNull();
  expect(stripe.contract).toBe("canceled");
  expect(stripe.calls).toContain(`DELETE /v1/subscriptions/${contractId}`);
  expect(stripe.calls).not.toContain("GET /v1/checkout/sessions");
  expect(stripe.refundPosts).toEqual([]);
  expect(await status(accepted.receipt)).toBe("complete");
});

test("非購入者の通常退会は Stripe が利用できなくても完了し、停止台帳を作らない", async () => {
  const account = await registered();
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(
    await db
      .prepare("SELECT account_id FROM payment_deletion_handoff WHERE account_id=?")
      .bind(account.id)
      .first(),
  ).toBeNull();
});

test("Refund の成功済み120円と応答喪失を照合し、事後失敗で同じ受付票を再処理する", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() + 40);
  await activeContract(account, contractId, Date.now());
  stripe.refunds.push({ id: "re_manual", status: "succeeded", amount: 120, metadata: {} });
  stripe.lostRefundResponse = true;
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual([360]);
  expect(await status(accepted.receipt)).toBe("complete");
  const original = await receiptTimes(account.id);

  stripe.refunds[1].status = "failed";
  stripe.newRefundStatus = "pending";
  stripe.lostRefundResponse = false;
  // There is no event for this failure. The periodic audit alone must reopen the same receipt.
  await tryDueWork();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await receiptTimes(account.id)).toEqual(original);
  expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual([360, 360]);
  expect(stripe.refundPosts[1].key).not.toEqual(stripe.refundPosts[0].key);

  stripe.refunds[2].status = "succeeded";
  const confirmed = {
    id: "evt_withdrawal_refund_updated",
    type: "refund.updated",
    livemode: false,
    data: { object: { id: stripe.refunds[2].id, charge: chargeId } },
  };
  await completeEvent(confirmed);
  await completeEvent(confirmed);
  expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual([360, 360]);
  expect(await status(accepted.receipt)).toBe("complete");
});

test.each(["before", "unknown", "after"] as const)(
  "決済と退会の同秒は管理者の判断を反映し、3DS の後着を拾う decision=%s",
  async (decision) => {
    const account = await registered();
    const stripe = stripeWithdrawal(account.ref, currentSec());
    stripe.invoiceStatus = "open";
    stripe.paymentStatus = "open";
    stripe.intentStatus = "requires_action";
    await activeContract(account, contractId, Date.now());
    const accepted = await acceptWithdrawal(account);
    await accepted.settled();
    expect(stripe.contract).toBe("canceled");
    expect(await status(accepted.receipt)).toBe("processing");
    expect(stripe.refundPosts).toEqual([]);

    const times = (await receiptTimes(account.id))!;
    stripe.paidAt = Math.floor(times.requested_at_ms / 1000);
    stripe.invoiceStatus = "paid";
    stripe.paymentStatus = "paid";
    stripe.intentStatus = "succeeded";
    await tryDueWork();
    expect(await status(accepted.receipt)).toBe("processing");
    expect(stripe.refundPosts).toEqual([]);

    const admin = await adminAccount();
    const path = "/api/admin/payments/withdrawals";
    const send = (suffix: string, data: object, headers = admin.headers) =>
      webRequest(
        path + suffix,
        {
          method: "POST",
          body: JSON.stringify(data),
          headers,
        },
        admin.adminEnv,
      );
    const inspection = await send("", { accountId: account.id }).response;
    expect(inspection.status).toBe(200);
    const evidence = await inspection.json<{
      generation: number;
      items: { issue: string; targetId: string }[];
    }>();
    expect(evidence.items).toContainEqual(
      expect.objectContaining({ issue: "same_second", targetId: paymentId }),
    );
    const input = {
      accountId: account.id,
      requestedAtMs: times.requested_at_ms,
      generation: evidence.generation,
      paymentId,
      chargeId,
      paidAtMs: stripe.paidAt * 1000,
      captureNotBeforeMs: stripe.chargeCreatedAt * 1000,
      amount: 480,
      currency: "jpy",
      decision,
      evidenceRef: "case/fixture/source",
      confirm: true,
    };
    expect(
      (await send("/resolve", { ...input, generation: input.generation + 1 }).response).status,
    ).toBe(409);
    expect((await send("/resolve", { ...input, chargeId: "ch_other" }).response).status).toBe(409);
    expect(
      (await send("/resolve", input, { ...admin.headers, Origin: "https://other.test" }).response)
        .status,
    ).toBe(403);
    const resolve = send("/resolve", input);
    expect((await resolve.response).status).toBe(202);
    await resolve.settled();
    expect((await send("/resolve", input).response).status).toBe(409);
    expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual(
      decision === "after" ? [480] : [],
    );
    expect(await status(accepted.receipt)).toBe(decision === "unknown" ? "processing" : "complete");
  },
);

test("送信済みで行先不明の Checkout は空走査で完了せず、失効との競合で成立した契約を停止する", async () => {
  const account = await registered();
  const settings = fixtureEnv(account);
  const stripe = stripeWithdrawal(account.ref, currentSec() + 40);
  const input = await checkoutInput(account, settings);
  const id = "cs_test_withdrawal_lost_create";
  const extraSessionId = "cs_test_withdrawal_extra_candidate";
  const knownSessionId = "cs_test_withdrawal_known";
  const knownContractId = "sub_withdrawal_known";
  let knownStatus = "open";
  let knownContract = "active";
  let creates = 0;
  let expires = 0;
  let found = false;
  let session: Record<string, unknown> = {};
  stripe.sessionHandler = (url, init) => {
    if (url.pathname === "/v1/checkout/sessions" && init?.method === "POST") {
      creates++;
      const params = new URLSearchParams(String(init.body));
      session = {
        id,
        object: "checkout.session",
        livemode: false,
        mode: "subscription",
        status: "open",
        customer: null,
        subscription: null,
        consent: null,
        currency: "jpy",
        amount_total: 480,
        payment_method_types: ["card"],
        client_reference_id: account.ref,
        expires_at: Number(params.get("expires_at")),
        metadata: { tb_attempt: params.get("metadata[tb_attempt]") },
      };
      return Response.json({ id }, { status: 503 });
    }
    if (url.pathname.startsWith(`/v1/checkout/sessions/${knownSessionId}`)) {
      if (url.pathname.endsWith("/line_items"))
        return Response.json(list([{ id: "li_known", price: { id: priceId }, quantity: 1 }]));
      if (url.pathname.endsWith("/expire")) knownStatus = "expired";
      return Response.json({
        ...session,
        id: knownSessionId,
        status: knownStatus,
        customer: customerId,
        subscription: null,
        consent: null,
        metadata: {},
      });
    }
    if (url.pathname === `/v1/subscriptions/${knownContractId}`) {
      if (init?.method === "DELETE") knownContract = "canceled";
      const contract = subscription(knownContractId, account.ref);
      return Response.json({
        ...contract,
        status: knownContract,
        ended_at: knownContract === "canceled" ? currentSec() : null,
        items: list(contract.items.data.map((item) => ({ ...item, quantity: 1 }))),
      });
    }
    if (url.pathname === "/v1/invoices" && url.searchParams.get("subscription") === knownContractId)
      return Response.json(list([]));
    if (url.pathname === "/v1/checkout/sessions") {
      expect(url.searchParams.has("status")).toBe(false);
      if (!url.searchParams.has("starting_after")) {
        const unrelated = { ...session, id: "cs_test_elsewhere", livemode: true };
        const extra = { ...session, id: extraSessionId, status: "expired" };
        return Response.json(list(found ? [unrelated, extra] : [unrelated], true));
      }
      return Response.json(list(found ? [session] : []));
    }
    if (url.pathname === `/v1/checkout/sessions/${extraSessionId}`)
      return Response.json({
        ...session,
        id: extraSessionId,
        status: "expired",
        subscription: null,
        consent: null,
      });
    if (url.pathname.endsWith("/line_items"))
      return Response.json(list([{ id: "li_withdrawal", price: { id: priceId }, quantity: 1 }]));
    if (url.pathname === `/v1/checkout/sessions/${id}/expire`) {
      expires++;
      session = {
        ...session,
        status: "complete",
        subscription: contractId,
        customer: customerId,
        consent: { terms_of_service: "accepted" },
      };
      return Response.json({}, { status: 400 });
    }
    if (url.pathname === `/v1/checkout/sessions/${id}`) return Response.json(session);
    return undefined;
  };
  expect((await post(account, "checkout", input, settings)).status).toBe(202);
  await db
    .prepare("UPDATE payment_checkout_attempts SET send_before_ms=0 WHERE account_id=?")
    .bind(account.id)
    .run();
  await db.batch([
    db
      .prepare("UPDATE payment_accounts SET stripe_customer_id=? WHERE account_id=?")
      .bind(customerId, account.id),
    db
      .prepare(`INSERT INTO payment_checkout_sessions
      (session_id,account_id,correlator,stripe_account_id,livemode,customer_id,price_id,status,verified)
      VALUES(?,?,?,?,0,?,?,'open',1)`)
      .bind(knownSessionId, account.id, account.ref, stripeAccountId, customerId, priceId),
    db
      .prepare(`INSERT INTO payment_subscriptions
      (subscription_id,account_id,stripe_customer_id,match_state,status,updated_at_ms)
      VALUES(?,?,?,'matched','active',0)`)
      .bind(knownContractId, account.id, customerId),
  ]);
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  const firstScan = stripe.calls.indexOf("GET /v1/checkout/sessions");
  for (const operation of [
    `POST /v1/checkout/sessions/${knownSessionId}/expire`,
    `DELETE /v1/subscriptions/${knownContractId}`,
  ]) {
    expect(stripe.calls).toContain(operation);
    expect(stripe.calls.indexOf(operation)).toBeLessThan(firstScan);
  }
  expect(await status(accepted.receipt)).toBe("processing");
  expect(await receiptTimes(account.id)).toMatchObject({ completed_at_ms: expect.any(Number) });
  await tryDueWork();
  expect(await status(accepted.receipt)).toBe("processing");
  expect(creates).toBe(1);

  found = true;
  await tryDueWork();
  expect(creates).toBe(1);
  expect(stripe.calls).toContain(`GET /v1/checkout/sessions/${extraSessionId}`);
  expect(stripe.calls).not.toContain("GET /v1/checkout/sessions/cs_test_elsewhere");
  expect(expires).toBe(1);
  expect(stripe.contract).toBe("canceled");
  expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual([480]);
  expect(await status(accepted.receipt)).toBe("complete");
});

test("返金と終端を別々の Stripe 読み直しで確認し、片方だけの成功では受付票を完了しない", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() + 40);
  stripe.blockCancel = true;
  stripe.refunds.push({
    id: "re_already_full",
    status: "succeeded",
    amount: 480,
    customer: null,
    metadata: {},
  });
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  expect(stripe.calls).toContain("GET /v1/refunds");
  expect(stripe.contract).toBe("active");
  expect(stripe.refundPosts).toEqual([]);
  expect(await status(accepted.receipt)).toBe("processing");
  stripe.blockCancel = false;
  await tryDueWork();
  expect(stripe.contract).toBe("canceled");
  expect(stripe.refundPosts).toEqual([]);
  expect(await status(accepted.receipt)).toBe("complete");
});

test("他の請求へ配賦された支払や明示的な別 Customer の Refund を自動返金しない", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() + 40);
  stripe.partialAllocationCustomer = "in_other";
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  expect(stripe.contract).toBe("canceled");
  expect(stripe.refundPosts).toEqual([]);
  expect(await status(accepted.receipt)).toBe("processing");

  stripe.partialAllocationCustomer = null;
  stripe.refunds.push({
    id: "re_wrong_customer",
    status: "succeeded",
    amount: 120,
    customer: "cus_other",
    metadata: {},
  });
  await tryDueWork();
  expect(stripe.refundPosts).toEqual([]);
  expect(await status(accepted.receipt)).toBe("processing");
});

test("復元境界の不一致では外部操作を送らず、元の送信記録の後着 Refund を照合する", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() + 40);
  stripe.blockRefundReadsAfterSend = true;
  stripe.lostRefundResponse = true;
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual([480]);
  expect(await status(accepted.receipt)).toBe("processing");
  const original = await receiptTimes(account.id);

  await db
    .prepare(`UPDATE oauth_write_boundary SET phase='restoring',opened_at_ms=NULL,database_id='other-source'
    WHERE id=1`)
    .run();
  stripe.blockRefundReadsAfterSend = false;
  // An accidental copy of a different Stripe account cannot obtain a connection.
  await db
    .prepare("UPDATE payment_stripe_accounts SET account_id='acct_wrong_withdrawal' WHERE id=1")
    .run();
  expect(await connectSupporter(env)).toBeNull();
  await db
    .prepare("UPDATE payment_stripe_accounts SET account_id=? WHERE id=1")
    .bind(stripeAccountId)
    .run();
  const connection = (await connectSupporter(env))!;
  expect(
    await reconcileSupporterRecovery(connection, { start: true, expireOpen: true }),
  ).toBeNull();
  expect(stripe.refundPosts).toHaveLength(1);

  await db
    .prepare("UPDATE oauth_write_boundary SET database_id=? WHERE id=1")
    .bind(env.OAUTH_WRITE_DB_ID)
    .run();
  expect(
    await reconcileSupporterRecovery(connection, { start: true, expireOpen: true }),
  ).toMatchObject({ phase: "known" });
  expect(await reconcileSupporterRecovery(connection, {})).toMatchObject({ phase: "withdrawals" });
  expect(await reconcileSupporterRecovery(connection, {})).toMatchObject({ phase: "withdrawals" });
  expect(await reconcileSupporterRecovery(connection, {})).toMatchObject({
    phase: "done",
    summary: { withdrawalHandoffs: 0, withdrawalRefundsPending: 0 },
  });
  expect(stripe.refundPosts).toHaveLength(1);
  expect(await receiptTimes(account.id)).toEqual(original);
  expect(await status(accepted.receipt)).toBe("complete");

  const token = "stale-worker";
  expect(
    await completePaymentDeletionHandoff(db, account.id, original!.requested_at_ms, 1, token, "1"),
  ).toBe(false);
});

test("完了後の後着請求で元の受付票を処理中に戻し、重複通知と定期照合から同じ受付を完了する", async () => {
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() + 40);
  stripe.invoiceCount = 0;
  await activeContract(account, contractId, Date.now());
  const accepted = await acceptWithdrawal(account);
  await accepted.settled();
  expect(await status(accepted.receipt)).toBe("complete");
  const original = await receiptTimes(account.id);

  stripe.invoiceCount = 1;
  stripe.newRefundStatus = "pending";
  const event = {
    id: "evt_late_withdrawal_invoice",
    type: "invoice.paid",
    livemode: false,
    data: {
      object: {
        id: "in_withdrawal",
        parent: { subscription_details: { subscription: contractId } },
      },
    },
  };
  await completeEvent(event);
  await completeEvent(event);
  expect(await status(accepted.receipt)).toBe("processing");
  await tryDueWork();
  expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual([480]);
  expect(await status(accepted.receipt)).toBe("processing");

  stripe.refunds[0].status = "succeeded";
  await tryDueWork();
  expect(await status(accepted.receipt)).toBe("complete");
  expect(await receiptTimes(account.id)).toEqual(original);
});
