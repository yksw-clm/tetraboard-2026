import { hourMs } from "@tetraboard/context-payments";
import { expect, test, vi } from "vitest";
import { paymentConfig } from "../src/adapters/payments/config";
import { D1PaymentStore } from "../src/adapters/payments/paymentStore";

import {
  completeEvent,
  db,
  env,
  installStripe,
  invoice,
  line,
  list,
  markDeleted,
  paymentAccount,
  paymentFixtures,
  stripeReconciliationHttp,
  verifiedPaymentReconciler,
  subscription,
  subscriptionEvent,
  subscriptionRow,
  supporterPath,
  webRequest,
} from "./paymentFixtures";

paymentFixtures();

const id = "sub_restriction";
const config = paymentConfig(env)!;

test("壊れた請求一覧で支払期限を巻き戻さず、確認した期間末解約は反映する", async () => {
  const { contract, through, membership, paid } = await paidSupporter();
  let response: () => Response = () => Response.json(list([]), { status: 503 });
  stripeReconciliationHttp((url) =>
    url.pathname === "/v1/invoices" ? response() : Response.json(contract),
  );
  await completeEvent(subscriptionEvent("evt_empty_503", id));
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 2,
    reconciled_gen: 1,
    paid_through_ms: through,
    last_error: "other",
  });
  expect(await membership()).toMatchObject({ active: true });

  contract.cancel_at_period_end = true;
  response = () => Response.json({ object: "list", data: [] });
  await completeEvent(subscriptionEvent("evt_incomplete_history_with_cancel", id));
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 3,
    reconciled_gen: 1,
    paid_through_ms: through,
    member_until_ms: through,
    cancel_at_period_end: 1,
  });
  expect(await membership()).toMatchObject({ active: false });

  response = () => Response.json(list([paid]));
  await completeEvent(subscriptionEvent("evt_history_restored", id));
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 4,
    reconciled_gen: 4,
    paid_through_ms: through,
    member_until_ms: through,
    last_error: null,
  });
});

async function paidSupporter() {
  const account = await paymentAccount();
  const now = Math.floor(Date.now() / 1000) * 1000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const contract = subscription(id, account.ref);
  const first = now - 1000_000;
  const through = now - 100_000;
  const paid = invoice("in_restriction_original", [line(id, first / 1000, through / 1000)]);
  installStripe({ [id]: contract }, { [id]: [paid] });
  await completeEvent(subscriptionEvent("evt_before_restriction", id));
  const membership = async () =>
    (
      await webRequest(supporterPath, {
        headers: { Cookie: account.cookie },
      }).response
    ).json();
  expect(await membership()).toMatchObject({ active: true });
  return { account, clock, contract, now, first, through, paid, membership };
}

type Contract = ReturnType<typeof subscription>;
type Paid = ReturnType<typeof invoice>;

function slowHistory(contract: Contract, paid: Paid, spend: (ms: number) => void) {
  const invoices = Object.fromEntries(
    [0, 1, 2, 3, 4].map((i) => [i === 0 ? "" : `in_older_${i - 1}`, i]),
  );
  return stripeReconciliationHttp((url) => {
    if (url.pathname === `/v1/subscriptions/${id}`) return Response.json(contract);
    expect(url.pathname).toBe("/v1/invoices");
    const page = invoices[url.searchParams.get("starting_after") ?? ""];
    expect(page).toBeDefined();
    spend(7_500);
    return Response.json(list([{ ...paid, id: `in_older_${page}` }], page < 4));
  });
}

test.each([
  "ended",
  "wrong_price",
  "reservation",
  "unpaid",
  "incomplete",
  "incomplete_expired",
  "deleted",
])("履歴が予算を超えても %s による制限を先に保存する", async (restriction) => {
  const { account, clock, contract, now, first, through, paid, membership } = await paidSupporter();
  let time = now;
  const endedAt = now - 10_000;

  if (restriction === "ended")
    Object.assign(contract, { ended_at: endedAt / 1000, status: "canceled" });
  if (restriction === "wrong_price") contract.items.data[0].price.id = "price_different";
  if (restriction === "reservation") contract.cancel_at_period_end = true;
  if (restriction === "deleted") await markDeleted(account.id);
  if (
    restriction === "unpaid" ||
    restriction === "incomplete" ||
    restriction === "incomplete_expired"
  )
    contract.status = restriction;

  slowHistory(contract, paid, (duration) => clock.mockReturnValue((time += duration)));
  await completeEvent(subscriptionEvent("evt_apply_restriction", id));
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 2,
    reconciled_gen: 1,
    match_state:
      restriction === "wrong_price"
        ? "wrong_price"
        : restriction === "deleted"
          ? "deleted_account"
          : "matched",
    first_paid_at_ms: first,
    paid_through_ms: through,
    member_until_ms:
      restriction === "ended" ? endedAt : restriction === "reservation" ? through : null,
    ended_at_ms: restriction === "ended" ? endedAt : null,
    cancel_at_period_end: restriction === "reservation" ? 1 : 0,
    reconciliation_progress: expect.any(String),
  });
  if (restriction === "deleted")
    expect(await membership()).toEqual({ message: "ログインしてください。" });
  else expect(await membership()).toMatchObject({ active: false });
});

test("走査中の通知は世代を残し、解約予約の取り消しによる延長は完了時に確定する", async () => {
  const { clock, contract, now, first, through, paid, membership } = await paidSupporter();
  const reserved = { ...contract, cancel_at_period_end: true };
  const reconciliation = await verifiedPaymentReconciler();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  stripeReconciliationHttp(async (url) => {
    if (url.pathname === `/v1/subscriptions/${id}`) return Response.json(reserved);
    expect(url.pathname).toBe("/v1/invoices");
    entered.resolve();
    await release.promise;
    clock.mockReturnValue(now + 22_500);
    return Response.json(list([paid], true));
  });
  const partial = completeEvent(subscriptionEvent("evt_before_reservation", id));
  try {
    await entered.promise;
    expect(await membership()).toMatchObject({ active: false, cancelAtPeriodEnd: true });
    await completeEvent(subscriptionEvent("evt_during_restriction", id));
  } finally {
    release.resolve();
    await partial;
  }
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 3,
    reconciled_gen: 1,
    member_until_ms: through,
  });
  expect(await membership()).toMatchObject({ active: false });

  const newThrough = now + 1_000_000;
  const renewed = invoice("in_restriction_renewed", [line(id, through / 1000, newThrough / 1000)]);
  installStripe({ [id]: contract }, { [id]: [renewed, paid] });
  expect(await reconciliation.reconcileSubscription(id)).toMatchObject({
    failed: false,
    saved: { pending: false },
  });
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 3,
    reconciled_gen: 3,
    first_paid_at_ms: first,
    paid_through_ms: newThrough,
    member_until_ms: newThrough + 24 * hourMs,
    cancel_at_period_end: 0,
    reconciliation_progress: null,
  });
  expect(await membership()).toMatchObject({ active: true, cancelAtPeriodEnd: false });
});

test.each(["ended", "active"])(
  "占有を失った %s の応答は新しい制限や期限を書き換えない",
  async (staleStatus) => {
    const { clock, contract, now, through, paid } = await paidSupporter();
    const ended = { ...contract, status: "canceled" as const, ended_at: now / 1000 - 10 };
    const stale = staleStatus === "ended" ? ended : contract;
    const fresh = staleStatus === "ended" ? contract : ended;
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    stripeReconciliationHttp(async (url) => {
      expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
      entered.resolve();
      await release.promise;
      return Response.json(stale);
    });
    const reconciliation = await verifiedPaymentReconciler();
    await new D1PaymentStore(db, config.correlationSecret).requestReconciliation(id, now);
    const old = reconciliation.reconcileSubscription(id);
    let saved;
    try {
      await entered.promise;
      clock.mockReturnValue(now + 60_001);
      installStripe({ [id]: fresh }, { [id]: [paid] });
      expect(await reconciliation.reconcileSubscription(id)).toMatchObject({
        failed: false,
        saved: { pending: false },
      });
      saved = await subscriptionRow(id);
    } finally {
      release.resolve();
      await old;
    }
    expect(saved).toMatchObject({
      requested_gen: 2,
      reconciled_gen: 2,
      status: fresh.status,
      reconciliation_progress: null,
      member_until_ms: staleStatus === "ended" ? through + 24 * hourMs : through,
    });
    expect(await subscriptionRow(id)).toEqual(saved);
  },
);

test("引き継ぐ照合がまだなくても、期限切れの占有では資格を制限できない", async () => {
  const { now, through } = await paidSupporter();
  const store = new D1PaymentStore(db, config.correlationSecret);
  await store.requestReconciliation(id, now);
  const lease = (await store.claimSubscription(id, now))!;
  expect(
    await store.restrictSubscription(
      id,
      lease,
      {
        hasPrice: false,
        supporterPriceId: config.priceId,
        stripeCustomerId: "cus_fixture",
        status: "canceled",
        cancelAtPeriodEnd: false,
        currentPeriodEndMs: null,
        endedAtMs: now,
        correlator: null,
      },
      now + 60_001,
    ),
  ).toBe(false);
  expect(await subscriptionRow(id)).toMatchObject({
    match_state: "matched",
    status: "active",
    member_until_ms: through + 24 * hourMs,
    lease_token: lease.token,
  });
});

test("削除通知より古い照合が完走しても、次の取得が失敗したときに資格は復活しない", async () => {
  const { contract, now, through, paid, membership } = await paidSupporter();
  const reserved = { ...contract, cancel_at_period_end: true };
  installStripe({ [id]: reserved }, { [id]: [paid] });
  await completeEvent(subscriptionEvent("evt_reservation_confirmed", id));
  expect(await membership()).toMatchObject({ active: false });

  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let retrieved = false;
  stripeReconciliationHttp(async (url) => {
    if (url.pathname === "/v1/invoices") {
      entered.resolve();
      await release.promise;
      return Response.json(list([paid]));
    }
    expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
    if (retrieved) return Response.json({ error: { type: "api_error" } }, { status: 503 });
    retrieved = true;
    return Response.json(contract);
  });

  const reconciliation = await verifiedPaymentReconciler();
  // 受付後の待機処理が遅れて、すでに確定した世代を取り直す場合です。
  const replay = reconciliation.reconcileSubscription(id);
  try {
    await entered.promise;
    await completeEvent(
      subscriptionEvent("evt_delete_after_reservation", id, "customer.subscription.deleted"),
    );
  } finally {
    release.resolve();
    await replay;
  }
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 3,
    reconciled_gen: 2,
    status: "active",
    member_until_ms: through,
    cancel_at_period_end: 1,
    attempts: 1,
    last_error: "other",
  });
  expect(await membership()).toMatchObject({ active: false, cancelAtPeriodEnd: true });

  const ended = { ...contract, status: "canceled" as const, ended_at: (now - 200_000) / 1000 };
  installStripe({ [id]: ended }, { [id]: [paid] });
  await reconciliation.reconcileSubscription(id);
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 3,
    reconciled_gen: 3,
    status: "canceled",
    member_until_ms: now - 200_000,
    attempts: 0,
    last_error: null,
  });
});

test("新しい世代を受け付けた後は、古い応答による先行制限を保存しない", async () => {
  const { clock, contract, now, through, membership } = await paidSupporter();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  stripeReconciliationHttp(async (url) => {
    expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
    entered.resolve();
    await release.promise;
    clock.mockReturnValue(now + 20_000);
    return Response.json({ ...contract, status: "unpaid" });
  });
  const old = completeEvent(subscriptionEvent("evt_older_restriction", id));
  try {
    await entered.promise;
    await completeEvent(subscriptionEvent("evt_newer_state", id, "customer.subscription.updated"));
  } finally {
    release.resolve();
    await old;
  }
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 3,
    reconciled_gen: 1,
    match_state: "matched",
    status: "active",
    member_until_ms: through + 24 * hourMs,
    attempts: 0,
    lease_token: null,
    next_attempt_at_ms: now + 20_000,
    reconciliation_progress: null,
  });
  expect(await membership()).toMatchObject({ active: true });
});
