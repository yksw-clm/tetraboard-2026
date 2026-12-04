import { hourMs } from "@tetraboard/context-payments";
import { expect, test, vi } from "vitest";
import { paymentConfig } from "../src/adapters/payments/config";
import { maintainPayments } from "../src/adapters/payments/reconciliation";
import * as monthlyKpi from "../src/kpi/monthly";
import worker from "../src/worker";
import {
  adminAccount,
  adminPath,
  clearPayments,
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
  postEvent,
  priceId,
  stripeReconciliationHttp,
  verifiedPaymentReconciler,
  subscription,
  subscriptionEvent,
  subscriptionRow,
  tableCount,
  webRequest,
} from "./paymentFixtures";

paymentFixtures();

const config = paymentConfig(env)!;
const day = 24 * hourMs;
const base = Date.UTC(2026, 11, 3);
const start = base / 1000 - 1_000;
const end = start + 3_000;
const cron = { scheduledTime: base } as ScheduledController;

test("解約予約後の古い作成イベントもStripeの最新状態で照合し、対象明細の期間だけを使う", async () => {
  const account = await paymentAccount();
  const id = "sub_unordered";
  const current = { ...subscription(id, account.ref), cancel_at_period_end: true };
  const network = stripeReconciliationHttp((url) => {
    if (url.pathname === "/v1/invoices")
      return Response.json(
        list([
          invoice("in_latest", [line(id, start, end, { id: "il_latest" })], true),
          invoice("in_old", [line(id, start - 100, start + 50)]),
        ]),
      );
    if (url.pathname === "/v1/invoices/in_latest/lines")
      return Response.json(
        list([
          line(id, start, end, { id: "il_latest" }),
          line(id, start + 5, end + 50, { price: "price_other" }),
          line("sub_other", start - 1000, end + 100),
        ]),
      );
    expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
    return Response.json(current);
  });
  await completeEvent(subscriptionEvent("evt_cancel", id, "customer.subscription.updated"));
  await completeEvent(subscriptionEvent("evt_old_create", id));
  expect(await subscriptionRow(id)).toMatchObject({
    status: "active",
    cancel_at_period_end: 1,
    member_until_ms: end * 1000,
    paid_through_ms: end * 1000,
    first_paid_at_ms: (start - 100) * 1000,
    current_period_end_ms: 2_900_000_000_000,
  });
  expect(network.mock.calls.filter(([url]) => String(url).includes("/lines"))).toHaveLength(2);
  expect(
    await db
      .prepare("SELECT correlator FROM payment_accounts WHERE account_id=?")
      .bind(account.id)
      .first("correlator"),
  ).toBe(account.ref);
});

test("Webhook、定期処理、管理照合は占有を共有し、引き継ぎ後に古い取得結果を破棄する", async () => {
  // Better Auth の期限判定には照合用の固定時刻と独立した有効なセッションを用意する。
  const admin = await adminAccount();
  let now = base;
  vi.spyOn(monthlyKpi, "savePreviousMonthKpi").mockResolvedValue();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.spyOn(console, "info").mockImplementation(() => {});
  const id = "sub_lease";
  const old = subscription(id, admin.ref);
  const latest = { ...old, cancel_at_period_end: true };
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<Response>();
  let reads = 0;
  stripeReconciliationHttp(async (url) => {
    if (url.pathname === "/v1/subscriptions") return Response.json(list([latest]));
    if (url.pathname === "/v1/invoices")
      return Response.json(list([invoice("in_lease", [line(id, start, end)])]));
    if (++reads === 1) {
      started.resolve();
      return release.promise;
    }
    return Response.json(latest);
  });

  const hook = await postEvent(subscriptionEvent("evt_lease", id));
  try {
    expect((await hook.response).status).toBe(200);
    await started.promise;
    await worker.scheduled(cron, env);
    expect(await (await admin.reconcile()).json()).toMatchObject({ deferred: 1, reconciled: 0 });
    expect(reads).toBe(1);
    now += 60_001;
    await worker.scheduled(cron, env);
    expect(reads).toBe(2);
    expect(await subscriptionRow(id)).toMatchObject({
      member_until_ms: end * 1000,
      cancel_at_period_end: 1,
      lease_token: null,
    });
  } finally {
    release.resolve(Response.json(old));
    await hook.settled();
  }
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 1,
    reconciled_gen: 1,
    member_until_ms: end * 1000,
    cancel_at_period_end: 1,
  });
});

test("照合中に別IDのWebhookが届くと新しい世代を再取得する", async () => {
  const account = await paymentAccount();
  const id = "sub_repeat";
  const initial = subscription(id, account.ref);
  const firstRead = Promise.withResolvers<void>();
  const release = Promise.withResolvers<Response>();
  let reads = 0;
  stripeReconciliationHttp((url) => {
    if (url.pathname === "/v1/invoices")
      return Response.json(list([invoice("in_repeat", [line(id, start, end)])]));
    if (++reads === 1) {
      firstRead.resolve();
      return release.promise;
    }
    return Response.json({ ...initial, cancel_at_period_end: true });
  });
  const hook = await postEvent(subscriptionEvent("evt_first", id));
  try {
    expect((await hook.response).status).toBe(200);
    await firstRead.promise;
    await completeEvent({
      id: "evt_second",
      type: "invoice.paid",
      livemode: false,
      data: { object: { parent: { subscription_details: { subscription: id } } } },
    });
    expect(await subscriptionRow(id)).toMatchObject({ requested_gen: 2, reconciled_gen: 0 });
    expect(reads).toBe(1);
  } finally {
    release.resolve(Response.json(initial));
    await hook.settled();
  }
  expect(reads).toBe(2);
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 2,
    reconciled_gen: 2,
    cancel_at_period_end: 1,
  });
  expect(
    await db
      .prepare(
        "SELECT COUNT(*) AS count FROM payment_webhook_events WHERE processed_at_ms IS NOT NULL",
      )
      .first("count"),
  ).toBe(2);
});

test("毎時処理は再試行時刻まで待ち、成功で期限を延ばして試行情報を戻す", async () => {
  const account = await paymentAccount();
  let now = base;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.spyOn(console, "info").mockImplementation(() => {});
  const id = "sub_retry";
  const current = subscription(id, account.ref);
  installStripe({ [id]: current }, { [id]: [invoice("in_before", [line(id, start, end)])] });
  await completeEvent(subscriptionEvent("evt_initial_paid", id));

  stripeReconciliationHttp(() => Response.json({ error: { type: "api_error" } }, { status: 500 }));
  await completeEvent(subscriptionEvent("evt_retry", id));
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 2,
    reconciled_gen: 1,
    attempts: 1,
    next_attempt_at_ms: now + 60_000,
    member_until_ms: end * 1000 + day,
    lease_token: null,
  });
  const updated = end + 900;
  const network = installStripe(
    { [id]: current },
    { [id]: [invoice("in_retry", [line(id, start, updated)])] },
  );
  network.mockClear();
  now += 59_999;
  await maintainPayments(db, config, base);
  expect(network).not.toHaveBeenCalled();
  now++;
  await maintainPayments(db, config, base);
  expect(await subscriptionRow(id)).toMatchObject({
    reconciled_gen: 2,
    attempts: 0,
    next_attempt_at_ms: null,
    member_until_ms: updated * 1000 + day,
  });
});

test("定期処理は期限到達、24時間照合なし、30日経過の受付を扱う", async () => {
  vi.spyOn(Date, "now").mockReturnValue(base);
  vi.spyOn(console, "info").mockImplementation(() => {});
  const expiring = "sub_expiring";
  const stale = "sub_stale";
  const recent = "sub_recent";
  const expiredAt = base - 30 * day;
  for (const [id, until, last] of [
    [expiring, base - 1, base - hourMs],
    [stale, null, base - day],
    [recent, null, base - day + 1],
  ] as const) {
    await db
      .prepare(`INSERT INTO payment_subscriptions
      (subscription_id,status,member_until_ms,reconciled_at_ms,updated_at_ms) VALUES (?,'active',?,?,?)`)
      .bind(id, until, last, last)
      .run();
  }
  await db
    .prepare(`INSERT INTO payment_webhook_events (event_id,event_type,received_at_ms)
    VALUES ('evt_expired','other',?), ('evt_kept','other',?)`)
    .bind(expiredAt - 1, expiredAt)
    .run();
  installStripe({ [expiring]: subscription(expiring), [stale]: subscription(stale) }, {});
  await maintainPayments(db, config, base);
  expect(fetch).toHaveBeenCalledTimes(6);
  expect(await subscriptionRow(expiring)).toMatchObject({ reconciled_at_ms: base });
  expect(await subscriptionRow(stale)).toMatchObject({ reconciled_at_ms: base });
  expect(await subscriptionRow(recent)).toMatchObject({ reconciled_at_ms: base - day + 1 });
  expect(await db.prepare("SELECT event_id FROM payment_webhook_events").first("event_id")).toBe(
    "evt_kept",
  );
});

test("期限から48時間を過ぎても、失敗した期限照合は再試行できる", async () => {
  let now = base;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const id = "sub_expiration_retry";
  const expires = now - 48 * hourMs;
  await db
    .prepare(`INSERT INTO payment_subscriptions
    (subscription_id,status,ended_at_ms,member_until_ms,reconciled_at_ms,updated_at_ms)
    VALUES (?,'canceled',?,?,?,?)`)
    .bind(id, expires, expires, expires - 1, expires - 1)
    .run();
  stripeReconciliationHttp(() => Response.json({ error: { type: "api_error" } }, { status: 500 }));
  vi.spyOn(monthlyKpi, "savePreviousMonthKpi").mockResolvedValue();
  await expect(worker.scheduled(cron, env)).rejects.toThrow(
    /^Scheduled maintenance failed: payment-reconcile$/,
  );
  expect(log).toHaveBeenCalledWith(
    "Payment reconciliation",
    expect.objectContaining({ failed: 1 }),
  );
  expect(log).toHaveBeenCalledWith(
    "Scheduled maintenance",
    expect.objectContaining({ job: "payment-reconcile", status: "failed" }),
  );
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 1,
    reconciled_gen: 0,
    attempts: 1,
    next_attempt_at_ms: now + 60_000,
  });
  now += 60_000;
  const latest = { ...subscription(id), status: "canceled" as const, ended_at: expires / 1000 };
  installStripe({ [id]: latest }, {});
  await maintainPayments(db, config, base);
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 1,
    reconciled_gen: 1,
    attempts: 0,
  });
});

test("全件照合は空のD1から復元し、複数ページ、照合不可、打ち切り、再開を扱う", async () => {
  const admin = await adminAccount();
  const deleted = await paymentAccount();
  await markDeleted(deleted.id);
  await db.prepare("DELETE FROM user WHERE id=?").bind(deleted.id).run();
  const a = "sub_restore_a",
    b = "sub_restore_b",
    c = "sub_restore_c",
    d = "sub_restore_d";
  installStripe(
    {
      [a]: subscription(a, admin.ref),
      [b]: subscription(b, "v1_" + "a".repeat(43)),
      [c]: subscription(c, deleted.ref),
      [d]: subscription(d, admin.ref),
    },
    {
      [a]: [invoice("in_restore_a", [line(a, start, end)])],
      [d]: [invoice("in_restore_d", [line(d, start, end + 20)])],
    },
  );

  const response = await admin.reconcile();
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result).toMatchObject({
    scanned: 4,
    reconciled: 4,
    unmatched: 1,
    deleted_account: 1,
    duplicates: 1,
    limitReached: 0,
    nextCursor: { phase: "known", after: null },
  });
  const {
    nextCursor: _nextCursor,
    summary: _summary,
    ...counts
  } = result as Record<string, unknown>;
  expect(Object.values(counts).every((value) => typeof value === "number")).toBe(true);
  expect(await subscriptionRow(a)).toMatchObject({
    match_state: "matched",
    member_until_ms: end * 1000 + day,
  });
  expect(await subscriptionRow(c)).toMatchObject({
    match_state: "deleted_account",
    member_until_ms: null,
  });
  expect(await tableCount("payment_webhook_events")).toBe(0);

  await clearPayments();
  const truncated = await (
    await verifiedPaymentReconciler()
  ).reconcileAllPayments({ phase: "stripe", after: null }, 2);
  expect(truncated).toMatchObject({
    scanned: 2,
    limitReached: 1,
    nextCursor: { phase: "stripe", after: b },
  });
  expect(await subscriptionRow(c)).toBeNull();
  const continued = await (await admin.reconcile(truncated.nextCursor!)).json();
  expect(continued).toMatchObject({
    scanned: 2,
    limitReached: 0,
    nextCursor: { phase: "known", after: null },
    deleted_account: 1,
  });
  expect(await (await admin.reconcile({ phase: "known", after: null })).json()).toMatchObject({
    scanned: 4,
    nextCursor: null,
    summary: { pending: 0, unmatched: 1, unmatchedOpen: 1 },
  });
  expect(await subscriptionRow(d)).toMatchObject({ member_until_ms: (end + 20) * 1000 + day });
});

test("管理照合は同一OriginとGoogle管理者セッションを要求する", async () => {
  const admin = await adminAccount();
  const other = await paymentAccount();
  for (const [headers, status] of [
    [{ ...admin.headers, Origin: "https://other.example.test" }, 403],
    [{ Origin: env.APP_ORIGIN }, 401],
    [other.headers, 403],
  ] as const) {
    const result = await webRequest(adminPath, { method: "POST", headers }, admin.adminEnv)
      .response;
    expect(result.status).toBe(status);
  }
  await db
    .prepare("UPDATE session SET loginProvider='discord' WHERE token=?")
    .bind(admin.token)
    .run();
  expect((await admin.reconcile()).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
  expect(await tableCount("payment_subscriptions")).toBe(0);
});

test("12件の支払い済み請求書から最初の期間と最新の期限を求める", async () => {
  const account = await paymentAccount();
  const id = "sub_invoice_history";
  const invoices = Array.from({ length: 12 }, (_, i) =>
    invoice(`in_history_${i}`, [line(id, start - i * 100, end - i * 100)]),
  );
  const network = installStripe({ [id]: subscription(id, account.ref) }, { [id]: invoices });
  await completeEvent(subscriptionEvent("evt_invoice_history", id));
  expect(await subscriptionRow(id)).toMatchObject({
    first_paid_at_ms: (start - 1_100) * 1000,
    paid_through_ms: end * 1000,
  });
  const invoiceCursors = network.mock.calls
    .map(([request]) => new URL(String(request)))
    .filter((url) => url.pathname === "/v1/invoices")
    .map((url) => url.searchParams.get("starting_after"));
  expect(invoiceCursors).toEqual([
    null,
    "in_history_1",
    "in_history_3",
    "in_history_5",
    "in_history_7",
    "in_history_9",
  ]);
});

test("照合できない価格と相関子は資格を作らない", async () => {
  const account = await paymentAccount();
  const wrong = "sub_wrong_price",
    missing = "sub_missing_ref",
    unknown = "sub_unknown_ref";
  const contracts = {
    [wrong]: subscription(wrong, account.ref, priceId + "_wrong"),
    [missing]: subscription(missing),
    [unknown]: subscription(unknown, "v1_" + "a".repeat(43)),
  };
  installStripe(contracts, {});
  for (const [id, state] of [
    [wrong, "wrong_price"],
    [missing, "unmatched"],
    [unknown, "unmatched"],
  ]) {
    await completeEvent(subscriptionEvent(`evt_${id}`, id));
    expect(await subscriptionRow(id)).toMatchObject({
      match_state: state,
      account_id: null,
      member_until_ms: null,
    });
  }
  expect(await tableCount("payment_accounts")).toBe(0);
});
