import { fullReconciliationTimeLimitMs, hourMs } from "@tetraboard/context-payments";
import { expect, test, vi } from "vitest";
import { paymentConfig } from "../src/adapters/payments/config";
import { maintainPayments } from "../src/adapters/payments/reconciliation";
import {
  advanceScheduledReconciliationRun,
  getOrStartScheduledReconciliationRun,
} from "../src/adapters/payments/reconciliationRuns";
import {
  adminAccount,
  adminPath,
  completeEvent,
  db,
  env,
  installStripe,
  invoice,
  line,
  list,
  paymentFixtures,
  stripeReconciliationHttp,
  subscription,
  subscriptionEvent,
  subscriptionRow,
  supporterPath,
  tableCount,
  webRequest,
} from "./paymentFixtures";

paymentFixtures();

const config = paymentConfig(env)!;
const scheduledAt = Date.UTC(2026, 11, 2, 18);
const dayMs = 24 * hourMs;

function subscriptionListCursors() {
  return vi
    .mocked(fetch)
    .mock.calls.map(([request]) => new URL(String(request)))
    .filter((url) => url.pathname === "/v1/subscriptions")
    .map((url) => url.searchParams.get("starting_after"));
}

test("日本時間3時台に開始し、途中で一覧の先頭に契約が増えても翌時に残りへ届く", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const ids = Array.from({ length: 103 }, (_, i) => `sub_daily_${i}`);
  const contracts = Object.fromEntries(ids.map((id) => [id, subscription(id)]));
  installStripe(contracts, {}, 100);
  await maintainPayments(db, config, scheduledAt - 1);
  expect(fetch).not.toHaveBeenCalled();
  await maintainPayments(db, config, scheduledAt);
  expect(await tableCount("payment_subscriptions")).toBe(100);
  expect(await getOrStartScheduledReconciliationRun(db, scheduledAt + hourMs, scheduledAt)).toEqual(
    {
      phase: "stripe",
      after: ids[99],
      startedAtMs: scheduledAt,
    },
  );

  vi.mocked(fetch).mockClear();
  const newId = "sub_daily_new";
  installStripe({ [newId]: subscription(newId), ...contracts }, {}, 100);
  await maintainPayments(db, config, scheduledAt + hourMs);
  expect(subscriptionListCursors()).toEqual([ids[99]]);
  const { results } = await db
    .prepare("SELECT subscription_id FROM payment_subscriptions")
    .all<{ subscription_id: string }>();
  expect(new Set(results.map((row) => row.subscription_id))).toEqual(new Set(ids));
  expect(await subscriptionRow(newId)).toBeNull();
  expect(
    await getOrStartScheduledReconciliationRun(db, scheduledAt + hourMs, scheduledAt),
  ).toMatchObject({ phase: "known", after: null });
  expect(
    log.mock.calls
      .filter(([label]) => label === "Full payment reconciliation")
      .map(([, counts]) => counts),
  ).toEqual([
    expect.objectContaining({ scanned: 100, limitReached: 1 }),
    expect.objectContaining({ scanned: 3, limitReached: 0 }),
  ]);
  expect(JSON.stringify(log.mock.calls)).not.toContain("sub_daily_");

  vi.mocked(fetch).mockClear();
  await maintainPayments(db, config, scheduledAt + 2 * hourMs);
  expect(subscriptionListCursors()).toEqual([]);
  expect(
    await getOrStartScheduledReconciliationRun(db, scheduledAt + 2 * hourMs, scheduledAt),
  ).toMatchObject({ phase: "known", after: [...ids].sort()[99] });
  await maintainPayments(db, config, scheduledAt + 3 * hourMs);
  expect(
    await getOrStartScheduledReconciliationRun(db, scheduledAt + 3 * hourMs, scheduledAt),
  ).toBeNull();
  vi.mocked(fetch).mockClear();
  installStripe({ [newId]: subscription(newId) }, {});
  await maintainPayments(db, config, scheduledAt + dayMs);
  expect(subscriptionListCursors()).toEqual([null]);
  expect(await subscriptionRow(newId)).toMatchObject({ reconciled_gen: 1 });
});

test("進捗更新は取得時のカーソルと開始時刻が一致する場合だけ反映する", async () => {
  const read = (at: number) => getOrStartScheduledReconciliationRun(db, at, at);
  const first = (await read(scheduledAt))!;
  const overlapping = (await read(scheduledAt))!;
  expect(first).toEqual(overlapping);
  await advanceScheduledReconciliationRun(db, first, { phase: "known", after: null }, scheduledAt);
  await advanceScheduledReconciliationRun(
    db,
    overlapping,
    { phase: "stripe", after: "sub_stale" },
    scheduledAt + 1,
  );
  const second = (await read(scheduledAt + hourMs))!;
  expect(second).toMatchObject({ phase: "known", after: null });
  await advanceScheduledReconciliationRun(db, second, null, scheduledAt + hourMs);
  const nextDay = scheduledAt + dayMs;
  expect(await read(nextDay)).toEqual({ phase: "stripe", after: null, startedAtMs: nextDay });
  await advanceScheduledReconciliationRun(db, overlapping, null, nextDay);
  expect(await read(nextDay + hourMs)).toEqual({
    phase: "stripe",
    after: null,
    startedAtMs: nextDay,
  });
});

test("Stripe の一覧取得が失敗したら終了扱いにせず、次の毎時実行で同じ位置から再試行する", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const initial = (await getOrStartScheduledReconciliationRun(db, scheduledAt, scheduledAt))!;
  const cursor = "sub_before_failure";
  await advanceScheduledReconciliationRun(
    db,
    initial,
    { phase: "stripe", after: cursor },
    scheduledAt,
  );
  stripeReconciliationHttp((url) => {
    expect(url.searchParams.get("starting_after")).toBe(cursor);
    return Response.json({ error: { type: "api_error" } }, { status: 500 });
  });
  await expect(maintainPayments(db, config, scheduledAt + hourMs)).rejects.toThrow(
    /^Payment reconciliation failed$/,
  );
  expect(log.mock.calls).toContainEqual([
    "Full payment reconciliation",
    expect.objectContaining({ failed: 1, listFailed: 1 }),
  ]);
  const id = "sub_after_failure";
  installStripe({ [cursor]: subscription(cursor), [id]: subscription(id) }, {});
  await maintainPayments(db, config, scheduledAt + 2 * hourMs);
  expect(await subscriptionRow(id)).toMatchObject({ reconciled_gen: 1 });
  expect(await subscriptionRow(cursor)).toBeNull();
});

test("管理 API は after の形式と長さを検証し、Stripe の開始位置に使う", async () => {
  const admin = await adminAccount();
  for (const after of [
    "",
    "sub_",
    "cus_other",
    "sub_has-hyphen",
    "sub_a\n",
    "sub_" + "a".repeat(252),
  ]) {
    expect((await admin.reconcile(after)).status).toBe(400);
  }
  for (const query of ["after=sub_a", "after=", "offset=100"]) {
    const response = await webRequest(
      `${adminPath}?${query}`,
      {
        method: "POST",
        headers: admin.headers,
      },
      admin.adminEnv,
    ).response;
    expect(response.status).toBe(400);
  }
  for (const body of ['{"after":', "null", "[]", '{"after":123}', '{"offset":100}']) {
    const response = await webRequest(
      adminPath,
      {
        method: "POST",
        headers: admin.headers,
        body,
      },
      admin.adminEnv,
    ).response;
    expect(response.status).toBe(400);
  }
  expect(fetch).not.toHaveBeenCalled();

  const cursor = "sub_A0_" + "z".repeat(248);
  const id = "sub_admin_after";
  installStripe({ [cursor]: subscription(cursor), [id]: subscription(id) }, {});
  const response = await admin.reconcile(cursor);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    scanned: 1,
    nextCursor: { phase: "known", after: null },
  });
  expect(subscriptionListCursors()).toEqual([cursor]);
  expect(await subscriptionRow(cursor)).toBeNull();
  expect(await subscriptionRow(id)).toMatchObject({ reconciled_gen: 1 });
});

test.each([false, true])(
  "照合要求を保存できない契約の手前で停止する（最初の契約で失敗 %s）",
  async (failsFirst) => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const preceding = "sub_preceding";
    const blocked = "sub_blocked";
    const later = "sub_later";
    const contracts = {
      ...(failsFirst ? {} : { [preceding]: subscription(preceding) }),
      [blocked]: subscription(blocked),
      [later]: subscription(later),
    };
    const expectedCursor = failsFirst ? null : preceding;
    installStripe(contracts, {});
    await db.exec(
      "CREATE TRIGGER fail_payment_request BEFORE INSERT ON payment_subscriptions WHEN NEW.subscription_id='sub_blocked' BEGIN SELECT RAISE(ABORT, 'sub_blocked'); END;",
    );
    try {
      await expect(maintainPayments(db, config, scheduledAt)).rejects.toThrow(
        /^Payment reconciliation failed$/,
      );
      expect(
        await getOrStartScheduledReconciliationRun(db, scheduledAt + hourMs, scheduledAt),
      ).toMatchObject({ phase: "stripe", after: expectedCursor });
      expect(await subscriptionRow(blocked)).toBeNull();
      expect(await subscriptionRow(later)).toBeNull();
      if (!failsFirst)
        expect(await subscriptionRow(preceding)).toMatchObject({ reconciled_gen: 1 });
      expect(log.mock.calls).toContainEqual([
        "Full payment reconciliation",
        expect.objectContaining({ failed: 1, requestFailed: 1, reconciled: failsFirst ? 0 : 1 }),
      ]);
      expect(JSON.stringify(log.mock.calls)).not.toContain("sub_blocked");
    } finally {
      await db.exec("DROP TRIGGER IF EXISTS fail_payment_request;");
    }
    vi.mocked(fetch).mockClear();
    await maintainPayments(db, config, scheduledAt + hourMs);
    expect(subscriptionListCursors()[0]).toBe(expectedCursor);
    expect(await subscriptionRow(blocked)).toMatchObject({ reconciled_gen: 1 });
    expect(await subscriptionRow(later)).toMatchObject({ reconciled_gen: 1 });
  },
);

test("要求を保存した契約のStripe照合が失敗しても、再試行と全件照合の完了を保存してから失敗を返す", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(Date, "now").mockReturnValue(scheduledAt);
  const failed = "sub_full_failure";
  const next = "sub_full_success";
  stripeReconciliationHttp((url) => {
    if (url.pathname === "/v1/subscriptions")
      return Response.json(list([subscription(failed), subscription(next)]));
    if (url.pathname === `/v1/subscriptions/${failed}`)
      return Response.json({ error: { type: "api_error", message: failed } }, { status: 500 });
    if (url.pathname === "/v1/invoices") return Response.json(list([]));
    return Response.json(subscription(next));
  });

  await expect(maintainPayments(db, config, scheduledAt)).rejects.toThrow(
    /^Payment reconciliation failed$/,
  );
  expect(await subscriptionRow(failed)).toMatchObject({
    requested_gen: 1,
    reconciled_gen: 0,
    attempts: 1,
    next_attempt_at_ms: scheduledAt + 60_000,
  });
  expect(await subscriptionRow(next)).toMatchObject({ reconciled_gen: 1 });
  expect(
    await getOrStartScheduledReconciliationRun(db, scheduledAt + hourMs, scheduledAt),
  ).toMatchObject({ phase: "known", after: null });
  expect(log.mock.calls).toContainEqual([
    "Full payment reconciliation",
    expect.objectContaining({ failed: 1, requestFailed: 0, reconciled: 1 }),
  ]);
  expect(JSON.stringify(log.mock.calls)).not.toContain(failed);
});

test.each(["cron", "admin"])(
  "%s は5分で照合を区切り、最後に保存した位置から再開できる",
  async (entry) => {
    const admin = await adminAccount();
    vi.spyOn(console, "info").mockImplementation(() => {});
    const started = Date.now();
    let now = started;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const first = "sub_time_first";
    const next = "sub_time_next";
    stripeReconciliationHttp((url) => {
      if (url.pathname === "/v1/subscriptions") {
        now = started + fullReconciliationTimeLimitMs - 1;
        return Response.json(list([subscription(first), subscription(next)]));
      }
      if (url.pathname === "/v1/invoices") {
        now = started + fullReconciliationTimeLimitMs;
        return Response.json(list([]));
      }
      return Response.json(subscription(first));
    });

    if (entry === "cron") {
      await maintainPayments(db, config, scheduledAt);
      expect(
        await getOrStartScheduledReconciliationRun(db, scheduledAt + hourMs, now),
      ).toMatchObject({
        phase: "stripe",
        after: first,
      });
    } else {
      expect(await (await admin.reconcile()).json()).toMatchObject({
        nextCursor: { phase: "stripe", after: first },
        scanned: 1,
        limitReached: 1,
        failed: 0,
      });
    }
    expect(await subscriptionRow(first)).toMatchObject({ reconciled_gen: 1 });
    expect(await subscriptionRow(next)).toBeNull();

    installStripe({ [first]: subscription(first), [next]: subscription(next) }, {});
    if (entry === "cron") await maintainPayments(db, config, scheduledAt + hourMs);
    else
      expect(await (await admin.reconcile(first)).json()).toMatchObject({
        nextCursor: { phase: "known", after: null },
      });
    expect(await subscriptionRow(next)).toMatchObject({ reconciled_gen: 1 });
  },
);

test("未対応の総数と終了していない未対応の件数を別々に返す", async () => {
  const admin = await adminAccount();
  const active = subscription("sub_count_open");
  const canceled = { ...subscription("sub_count_canceled"), status: "canceled" as const };
  const expired = { ...subscription("sub_count_expired"), status: "incomplete_expired" as const };
  const ended = { ...subscription("sub_count_ended"), ended_at: scheduledAt / 1000 };
  const matched = subscription("sub_count_matched", admin.ref);
  installStripe(
    Object.fromEntries([active, canceled, expired, ended, matched].map((s) => [s.id, s])),
    {},
  );

  const response = await admin.reconcile(null);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    unmatched: 4,
    unmatchedOpen: 1,
    reconciled: 5,
    summary: { pending: 0, unmatched: 4, unmatchedOpen: 1, wrongPriceOpen: 0 },
  });
  expect(subscriptionListCursors()[0]).toBeNull();
});

test("Stripe 一覧から外れた既知の契約を known 段で照合し、資格を無効にする", async () => {
  const admin = await adminAccount();
  const id = "sub_changed_price";
  const start = Math.floor(Date.now() / 1000) - 100;
  const current = subscription(id, admin.ref);
  const read = async () =>
    (await webRequest(supporterPath, { headers: { Cookie: admin.cookie } }).response).json();
  installStripe(
    { [id]: current },
    { [id]: [invoice("in_changed_price", [line(id, start, start + 1000)])] },
  );
  await completeEvent(subscriptionEvent("evt_changed_price", id));
  expect(await read()).toMatchObject({ active: true });

  const changed = subscription(id, admin.ref, "price_other");
  installStripe(
    { [id]: changed },
    { [id]: [invoice("in_changed_price", [line(id, start, start + 1000)])] },
  );
  await db
    .prepare(
      "UPDATE payment_subscriptions SET requested_gen=requested_gen+1 WHERE subscription_id=?",
    )
    .bind(id)
    .run();
  expect(await (await admin.reconcile()).json()).toMatchObject({
    scanned: 0,
    nextCursor: { phase: "known", after: null },
    summary: { pending: 1, unmatched: 0, unmatchedOpen: 0, wrongPriceOpen: 0 },
  });
  expect(await read()).toMatchObject({ active: true });

  expect(await (await admin.reconcile({ phase: "known", after: null })).json()).toMatchObject({
    scanned: 1,
    nextCursor: null,
    summary: { pending: 0, unmatched: 0, unmatchedOpen: 0, wrongPrice: 1, wrongPriceOpen: 1 },
  });
  expect(await read()).toMatchObject({ active: false, until: null });
});

test("known 段で照合要求の保存に失敗した位置はその段で再開する", async () => {
  const admin = await adminAccount();
  const ids = ["sub_known_a", "sub_known_b", "sub_known_c"];
  const network = installStripe(Object.fromEntries(ids.map((id) => [id, subscription(id)])), {});
  for (const id of ids)
    await db
      .prepare("INSERT INTO payment_subscriptions(subscription_id,updated_at_ms) VALUES(?,?)")
      .bind(id, scheduledAt)
      .run();
  await db.exec(
    "CREATE TRIGGER fail_known_request BEFORE INSERT ON payment_subscriptions WHEN NEW.subscription_id='sub_known_b' BEGIN SELECT RAISE(ABORT, 'blocked'); END;",
  );
  const cursor = { phase: "known", after: ids[0] } as const;
  try {
    expect(await (await admin.reconcile({ phase: "known", after: null })).json()).toMatchObject({
      nextCursor: cursor,
      requestFailed: 1,
    });
    expect(await subscriptionRow(ids[0])).toMatchObject({ reconciled_gen: 1 });
    expect(await subscriptionRow(ids[1])).toMatchObject({ requested_gen: 0 });
    expect(await subscriptionRow(ids[2])).toMatchObject({ requested_gen: 0 });
  } finally {
    await db.exec("DROP TRIGGER fail_known_request;");
  }
  network.mockClear();
  expect(await (await admin.reconcile(cursor)).json()).toMatchObject({
    scanned: 2,
    nextCursor: null,
    summary: { pending: 0, unmatched: 3, unmatchedOpen: 3 },
  });
  expect(subscriptionListCursors()).toEqual([]);
});
