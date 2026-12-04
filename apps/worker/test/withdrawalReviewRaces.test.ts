import { expect, test } from "vitest";
import { completeEvent, customerId, db } from "./paymentFixtures";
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
  paymentId,
  status,
  stripeWithdrawal,
  tryDueWork,
} from "./withdrawalFixtures";

supporterOperationFixtures();

const generation = (accountId: string) =>
  db
    .prepare("SELECT requested_gen FROM payment_deletion_handoff WHERE account_id=?")
    .bind(accountId)
    .first<number>("requested_gen");

test.each(["completed", "first_external", "first_dispatch"] as const)(
  "返金失敗の署名通知は先行していた成功照合を無効にする %s",
  async (scenario) => {
    const account = await registered();
    const time = currentSec() + 40;
    const stripe = stripeWithdrawal(account.ref, time);
    await activeContract(account, contractId, Date.now());
    if (scenario === "first_external")
      stripe.refunds.push({
        id: "re_manual_initial",
        amount: 480,
        status: "succeeded",
        metadata: {},
      });
    let settledReceipt: string | undefined;
    if (scenario === "completed") {
      const accepted = await acceptWithdrawal(account);
      await accepted.settled();
      settledReceipt = accepted.receipt;
      expect(await status(settledReceipt)).toBe("complete");
    }
    const reached = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let reads = 0;
    stripe.sessionHandler = (url, init) => {
      if (scenario === "first_dispatch") {
        if (url.pathname !== "/v1/refunds" || init?.method !== "POST" || stripe.refundPosts.length)
          return;
        const body = new URLSearchParams(String(init.body));
        const refund = {
          id: "re_initial_sent",
          amount: 480,
          status: "succeeded" as const,
          metadata: { tb_withdrawal: body.get("metadata[tb_withdrawal]")! },
        };
        stripe.refunds.push(refund);
        stripe.refundPosts.push({
          amount: 480,
          key: new Headers(init.headers).get("Idempotency-Key"),
        });
        reached.resolve();
        return release.promise.then(() =>
          Response.json({
            ...refund,
            status: "succeeded",
            object: "refund",
            charge: chargeId,
            currency: "jpy",
            payment_intent: "pi_withdrawal",
            created: time,
          }),
        );
      }
      if (url.pathname !== `/v1/charges/${chargeId}` || ++reads !== 2) return;
      const old = Response.json({
        id: chargeId,
        object: "charge",
        livemode: false,
        amount: 480,
        amount_captured: 480,
        amount_refunded: 480,
        paid: true,
        captured: true,
        disputed: false,
        customer: customerId,
        currency: "jpy",
        payment_intent: "pi_withdrawal",
        created: stripe.chargeCreatedAt,
        status: "succeeded",
        payment_method_details: { type: "card" },
      });
      reached.resolve();
      return release.promise.then(() => old);
    };
    const accepted = settledReceipt ? null : await acceptWithdrawal(account);
    const receipt = settledReceipt ?? accepted!.receipt;
    const audit = accepted ? accepted.settled() : tryDueWork();
    try {
      await reached.promise;
      if (scenario !== "completed")
        expect(
          await db
            .prepare("SELECT evidence FROM payment_withdrawal_work WHERE target_id=?")
            .bind(paymentId)
            .first("evidence"),
        ).toBeNull();
      const before = await generation(account.id);
      stripe.refunds[0].status = "failed";
      stripe.newRefundStatus = "pending";
      const notice = {
        id: "evt_audit_race_refund_failed",
        type: "refund.failed",
        livemode: false,
        data: { object: { id: stripe.refunds[0].id, charge: chargeId } },
      };
      await completeEvent(notice);
      expect(await status(receipt)).toBe("processing");
      expect(await generation(account.id)).toBe(before! + 1);
      await completeEvent(notice);
      expect(await generation(account.id)).toBe(before! + 1);
    } finally {
      release.resolve();
      await audit;
    }
    expect(await status(receipt)).toBe("processing");
    expect(stripe.refundPosts.map(({ amount }) => amount)).toEqual(
      scenario === "first_external" ? [480] : [480, 480],
    );
    stripe.refunds.at(-1)!.status = "succeeded";
    await tryDueWork();
    expect(await status(receipt)).toBe("complete");
  },
);
