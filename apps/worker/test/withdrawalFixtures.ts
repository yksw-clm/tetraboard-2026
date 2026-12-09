import { expect } from "vitest";
import { maintainSupporterWithdrawals } from "../src/adapters/payments/supporterWithdrawal";
import { origin } from "./accountFixtures";
import {
  customerId,
  db,
  env,
  invoice,
  line,
  list,
  priceId,
  subscription,
  webRequest,
} from "./paymentFixtures";
import { verified } from "./privacyFixtures";
import { type registered, stripeOperationFixture } from "./supporterOperationFixtures";

export const contractId = "sub_withdrawal";
export const invoiceId = "in_withdrawal";
export const paymentId = "inpay_withdrawal";
export const chargeId = "ch_withdrawal";
const intentId = "pi_withdrawal";
export const currentSec = () => Math.floor(Date.now() / 1000);

function withdraw(account: Awaited<ReturnType<typeof registered>>, cookie: string) {
  return webRequest("/api/account/deletion/confirm", {
    method: "POST",
    headers: { ...account.headers, Cookie: cookie, Origin: origin },
    body: JSON.stringify({ confirm: true }),
  });
}

export async function acceptWithdrawal(account: Awaited<ReturnType<typeof registered>>) {
  const job = withdraw(account, await verified(account, Date.now() + 600_000, db));
  const response = await job.response;
  expect(response.status).toBe(202);
  const accepted = await response.json<{ receipt: string; status: string }>();
  expect(accepted.status).toBe("processing");
  return { receipt: accepted.receipt, settled: job.settled };
}

export async function status(receipt: string) {
  const response = await webRequest("/api/account/deletion/status", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ receipt }),
  }).response;
  expect(response.status).toBe(200);
  return (await response.json<{ status: string }>()).status;
}

export async function tryDueWork() {
  // Move explicitly through the scheduler boundary without changing Stripe's event timestamps.
  await db.batch([
    db.prepare("UPDATE payment_deletion_handoff SET next_attempt_at_ms=0"),
    db.prepare("UPDATE payment_withdrawal_work SET next_attempt_at_ms=0"),
  ]);
  await maintainSupporterWithdrawals(env);
}

export async function receiptTimes(accountId: string) {
  return db
    .prepare("SELECT requested_at_ms,completed_at_ms FROM deleted_accounts WHERE id=?")
    .bind(accountId)
    .first<{ requested_at_ms: number; completed_at_ms: number | null }>();
}

type RefundState = "succeeded" | "pending" | "failed";
type Refund = {
  id: string;
  status: RefundState;
  amount: number;
  customer?: string | null;
  metadata: Record<string, string>;
};

export function stripeWithdrawal(
  ref: string,
  time: number,
  options?: { price?: string; initiallyEnded?: boolean },
) {
  const price = options?.price ?? priceId;
  const state = {
    paidAt: time,
    chargeCreatedAt: time - 20,
    captureMethod: "automatic",
    attachedExisting: false,
    invoiceCount: 1,
    contract: options?.initiallyEnded ? "canceled" : "active",
    invoiceStatus: "paid",
    paymentStatus: "paid",
    intentStatus: "succeeded",
    refunds: [] as Refund[],
    newRefundStatus: "succeeded" as RefundState,
    lostRefundResponse: false,
    blockCancel: false,
    blockRefundReadsAfterSend: false,
    refundPosts: [] as { amount: number; key: string | null }[],
    calls: [] as string[],
    sessionHandler: undefined as
      | ((url: URL, init?: RequestInit) => Response | Promise<Response> | undefined)
      | undefined,
    partialAllocationCustomer: null as string | null,
  };
  const contract = () => {
    const value = subscription(contractId, ref, price);
    return {
      ...value,
      status: state.contract,
      cancel_at_period_end: state.contract === "active",
      ended_at: state.contract === "canceled" ? time : null,
      items: list(value.items.data.map((item) => ({ ...item, quantity: 1 }))),
    };
  };
  const paidInvoice = () => ({
    ...invoice(invoiceId, [line(contractId, time - 20, time + 300, { price })]),
    currency: "jpy",
    status: state.invoiceStatus,
    auto_advance: false,
    amount_paid: state.paymentStatus === "paid" ? 480 : 0,
    status_transitions: {
      finalized_at: time - 20,
      paid_at: state.paymentStatus === "paid" ? state.paidAt : null,
    },
  });
  const payment = () => ({
    id: paymentId,
    object: "invoice_payment",
    amount_paid: state.paymentStatus === "paid" ? 480 : null,
    invoice: invoiceId,
    livemode: false,
    currency: "jpy",
    is_default: !state.attachedExisting,
    payment: { type: "payment_intent", payment_intent: intentId },
    status: state.paymentStatus,
    status_transitions: { paid_at: state.paymentStatus === "paid" ? state.paidAt : null },
  });
  const completeRefund = (refund: Refund) => ({
    object: "refund",
    charge: chargeId,
    payment_intent: intentId,
    currency: "jpy",
    created: time,
    ...refund,
  });
  stripeOperationFixture(async (url, init) => {
    const method = init?.method ?? "GET";
    const path = url.pathname;
    state.calls.push(`${method} ${path}`);
    const session = state.sessionHandler?.(url, init);
    if (session) return session;
    if (path === "/v1/checkout/sessions") {
      expect(url.searchParams.has("status")).toBe(false);
      return Response.json(list([]));
    }
    if (path === "/v1/subscriptions") return Response.json(list([contract()]));
    if (path === `/v1/subscriptions/${contractId}`) {
      if (method === "DELETE") {
        const cancel = new URLSearchParams(url.search || String(init?.body ?? ""));
        expect(cancel.get("invoice_now")).toBe("false");
        expect(cancel.get("prorate")).toBe("false");
        if (state.blockCancel) return Response.json(contract(), { status: 503 });
        state.contract = "canceled";
      }
      return Response.json(contract());
    }
    if (path === "/v1/invoiceitems") {
      expect(url.searchParams.has("pending")).toBe(false);
      return Response.json(list([]));
    }
    if (path === "/v1/invoices")
      return Response.json(list(state.invoiceCount ? [paidInvoice()] : []));
    if (path === `/v1/invoices/${invoiceId}`) return Response.json(paidInvoice());
    if (path === "/v1/invoice_payments") {
      if (url.searchParams.get("payment[payment_intent]")) {
        expect(url.searchParams.get("payment[payment_intent]")).toBe(intentId);
        if (state.partialAllocationCustomer)
          return Response.json(
            list([
              payment(),
              { ...payment(), id: "inpay_other", invoice: state.partialAllocationCustomer },
            ]),
          );
      } else {
        expect(url.searchParams.get("invoice")).toBe(invoiceId);
      }
      return Response.json(list([payment()]));
    }
    if (path === `/v1/invoice_payments/${paymentId}`) return Response.json(payment());
    if (path === `/v1/payment_intents/${intentId}`)
      return Response.json({
        id: intentId,
        object: "payment_intent",
        livemode: false,
        amount_received: state.intentStatus === "succeeded" ? 480 : 0,
        currency: "jpy",
        customer: customerId,
        capture_method: state.captureMethod,
        latest_charge: state.intentStatus === "succeeded" ? chargeId : null,
        status: state.intentStatus,
      });
    if (path === `/v1/charges/${chargeId}`)
      return Response.json({
        id: chargeId,
        object: "charge",
        livemode: false,
        amount: 480,
        amount_captured: 480,
        amount_refunded: state.refunds.reduce(
          (sum, refund) => sum + (refund.status === "succeeded" ? refund.amount : 0),
          0,
        ),
        paid: true,
        captured: true,
        disputed: false,
        customer: customerId,
        currency: "jpy",
        payment_intent: intentId,
        created: state.chargeCreatedAt,
        status: "succeeded",
        payment_method_details: { type: "card" },
      });
    if (path === "/v1/refunds") {
      if (method === "POST") {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get("charge")).toBe(chargeId);
        const amount = Number(body.get("amount"));
        state.refundPosts.push({ amount, key: new Headers(init?.headers).get("Idempotency-Key") });
        const refund = {
          id: `re_withdrawal_${state.refundPosts.length}`,
          amount,
          status: state.newRefundStatus,
          metadata: { tb_withdrawal: body.get("metadata[tb_withdrawal]")! },
        };
        state.refunds.push(refund);
        return Response.json(completeRefund(refund), {
          status: state.lostRefundResponse ? 503 : 200,
        });
      }
      if (state.blockRefundReadsAfterSend && state.refundPosts.length)
        return Response.json(list([]), { status: 503 });
      expect(url.searchParams.get("charge")).toBe(chargeId);
      if (state.refunds.length > 1 && !url.searchParams.has("starting_after"))
        return Response.json(list(state.refunds.slice(0, 1).map(completeRefund), true));
      return Response.json(
        list(
          (url.searchParams.has("starting_after") ? state.refunds.slice(1) : state.refunds).map(
            completeRefund,
          ),
        ),
      );
    }
    throw new Error(`Unexpected Stripe path: ${path}`);
  });
  return state;
}
