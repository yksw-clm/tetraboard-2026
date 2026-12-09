import {
  startSubscriptionProgress,
  subscriptionReconciliationBudgetMs,
} from "@tetraboard/context-payments";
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
import { registered } from "./supporterOperationFixtures";

paymentFixtures();

const config = paymentConfig(env)!;

async function savedProgress(id: string) {
  const row = (await subscriptionRow(id))!;
  return JSON.parse(String(row.reconciliation_progress));
}

function insertCandidates(count: number) {
  return db
    .prepare(`WITH RECURSIVE numbers(value) AS (
      VALUES(1) UNION ALL SELECT value+1 FROM numbers WHERE value<?
    )
    INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt)
    SELECT printf('!candidate_%04d',value),'candidate',printf('candidate_%04d@example.test',value),1,1,1
    FROM numbers`)
    .bind(count)
    .run();
}

test("長い請求書履歴と候補を複数回で走査し、完了時にだけ資格を公開する", async () => {
  const account = await paymentAccount();
  const id = "sub_resume_history";
  const start = Math.floor(Date.now() / 1000) - 1000;
  let now = start * 1000 + 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  await insertCandidates(2100);
  try {
    const periods = installLongInvoiceHistory(id, account.ref, start, (ms) => {
      now += ms;
    });
    const reconciliation = await verifiedPaymentReconciler();
    await new D1PaymentStore(db, config.correlationSecret).requestReconciliation(id, now);
    const read = async () =>
      (await webRequest(supporterPath, { headers: { Cookie: account.cookie } }).response).json();
    for (const expected of [
      {
        invoiceAfter: "in_newest",
        paidThroughMs: periods.until,
        firstPaidAtMs: start * 1000,
        invoice: { id: "in_long", after: "il_2" },
      },
      { invoicesComplete: true, accountAfter: "!candidate_2000", firstPaidAtMs: periods.first },
    ]) {
      expect(await reconciliation.reconcileSubscription(id)).toEqual({
        saved: null,
        failed: false,
      });
      expect(await savedProgress(id)).toMatchObject(expected);
      expect(await subscriptionRow(id)).toMatchObject({
        requested_gen: 1,
        reconciled_gen: 0,
        attempts: 0,
        member_until_ms: null,
        paid_through_ms: null,
        first_paid_at_ms: null,
        lease_token: null,
        next_attempt_at_ms: now + 60_000,
      });
      expect(await read()).toMatchObject({ active: false, firstPaidAt: null });
      now += 60_000;
    }
    expect(await reconciliation.reconcileSubscription(id)).toMatchObject({
      failed: false,
      saved: { pending: false },
    });
    expect(await subscriptionRow(id)).toMatchObject({
      reconciled_gen: 1,
      paid_through_ms: periods.until,
      first_paid_at_ms: periods.first,
    });
    expect(await read()).toMatchObject({
      active: true,
      firstPaidAt: new Date(periods.first).toISOString(),
    });
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => new URL(String(url)));
    expect(
      urls
        .filter((url) => url.pathname === "/v1/invoices")
        .map((url) => url.searchParams.get("starting_after")),
    ).toEqual([null, "in_long"]);
    expect(
      urls
        .filter((url) => url.pathname === "/v1/invoices/in_long/lines")
        .map((url) => url.searchParams.get("starting_after")),
    ).toEqual(["il_0", "il_1", "il_2"]);
  } finally {
    await db.prepare("DELETE FROM user WHERE id GLOB '!candidate_*'").run();
  }
});

function installLongInvoiceHistory(
  id: string,
  ref: string,
  start: number,
  spend: (ms: number) => void,
) {
  const until = (start + 5000) * 1000;
  const first = (start - 1000) * 1000;
  const newest = invoice("in_newest", [line(id, start, start + 5000, { id: "il_new" })], true);
  const long = invoice("in_long", [line(id, start - 500, start, { id: "il_0" })], true);
  const oldest = invoice("in_oldest", [line(id, start - 1000, start - 500)]);
  stripeReconciliationHttp((url) => {
    const after = url.searchParams.get("starting_after");
    if (url.pathname === "/v1/invoices") {
      spend(3_000);
      if (after === null) return Response.json(list([newest, long], true));
      expect(after).toBe("in_long");
      return Response.json(list([oldest]));
    }
    if (url.pathname === "/v1/invoices/in_newest/lines") {
      spend(7_000);
      expect(after).toBe("il_new");
      return Response.json(list([line(id, start, start + 5000)]));
    }
    if (url.pathname === "/v1/invoices/in_long/lines") {
      spend(4_000);
      const page = Number(after?.slice("il_".length)) + 1;
      return Response.json(
        list([line(id, start - 100 * page, start, { id: `il_${page}` })], page < 3),
      );
    }
    expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
    spend(2_000);
    return Response.json(subscription(id, ref));
  });
  return { until, first };
}

test("期限切れの占有は途中経過も確定値も保存できず、新しい占有の累積が残る", async () => {
  const store = new D1PaymentStore(db, config.correlationSecret);
  const id = "sub_expired_worker";
  const now = Date.now();
  await store.requestReconciliation(id, now);
  const first = (await store.claimSubscription(id, now))!;
  const progress = startSubscriptionProgress(null, first.generation);
  const stale = { ...progress, paidThroughMs: 10, firstPaidAtMs: 5 };
  const snapshot = {
    stripeCustomerId: "cus_fixture",
    correlator: null,
    accountId: null,
    matchState: "unmatched" as const,
    status: "active",
    cancelAtPeriodEnd: false,
    currentPeriodEndMs: null,
    endedAtMs: null,
    paidThroughMs: 10,
    firstPaidAtMs: 5,
    memberUntilMs: null,
  };
  const expired = now + 60_001;
  await store.checkpointSubscription(id, first, stale, expired, expired + 60_000);
  expect(await store.saveSubscription(id, first, snapshot, expired)).toBeNull();
  expect(await subscriptionRow(id)).toMatchObject({
    reconciliation_progress: null,
    reconciled_gen: 0,
  });

  const second = (await store.claimSubscription(id, expired))!;
  const newer = { ...progress, paidThroughMs: 20, firstPaidAtMs: 2 };
  await Promise.all([
    store.checkpointSubscription(id, first, stale, expired, expired + 60_000),
    store.checkpointSubscription(id, second, newer, expired, expired + 60_000),
  ]);
  expect(await savedProgress(id)).toMatchObject({ paidThroughMs: 20, firstPaidAtMs: 2 });
  const latest = (await store.claimSubscription(id, expired + 60_000))!;
  await store.saveSubscription(
    id,
    latest,
    { ...snapshot, paidThroughMs: 20, firstPaidAtMs: 2 },
    expired + 60_000,
  );
  expect(await store.saveSubscription(id, first, snapshot, expired + 60_000)).toBeNull();
  expect(await subscriptionRow(id)).toMatchObject({
    paid_through_ms: 20,
    first_paid_at_ms: 2,
    reconciled_gen: 1,
    attempts: 0,
  });
});

test("Stripe の呼び出しを残り予算で打ち切ったときは、失敗回数を増やさずに再開点を保存する", async () => {
  const id = "sub_budget_timeout";
  const started = Date.now();
  let now = started;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const start = Math.floor(started / 1000);
  const paid = invoice("in_before_timeout", [line(id, start, start + 500)]);
  stripeReconciliationHttp((url, init) => {
    if (url.pathname !== "/v1/invoices") return Response.json(subscription(id));
    if (!url.searchParams.has("starting_after")) {
      now = started + subscriptionReconciliationBudgetMs - 2;
      return Response.json(list([paid], true));
    }
    const signal = init!.signal!;
    return new Promise((_resolve, reject) => {
      signal.addEventListener(
        "abort",
        () => {
          now = started + subscriptionReconciliationBudgetMs;
          reject(signal.reason);
        },
        { once: true },
      );
    });
  });
  const reconciliation = await verifiedPaymentReconciler();
  await new D1PaymentStore(db, config.correlationSecret).requestReconciliation(id, now);
  expect(await reconciliation.reconcileSubscription(id)).toEqual({ saved: null, failed: false });
  expect(await savedProgress(id)).toMatchObject({
    invoiceAfter: paid.id,
    paidThroughMs: (start + 500) * 1000,
  });
  expect(await subscriptionRow(id)).toMatchObject({
    attempts: 0,
    next_attempt_at_ms: now + 60_000,
    reconciled_gen: 0,
    paid_through_ms: null,
  });
});

test("通常の取得障害でも最後に保存したページから再開し、失敗した試行の期間を混ぜない", async () => {
  const id = "sub_badge_checkpoint_failure";
  const start = Date.parse("2032-01-31T00:20:30+09:00");
  const paidUntil = Date.parse("2032-02-29T00:20:30+09:00");
  const resumed = paidUntil + 2 * 86_400_000;
  const end = Date.parse("2032-03-31T00:20:30+09:00");
  let now = start;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const account = await registered();
  await db
    .prepare("UPDATE session SET expiresAt=? WHERE userId=?")
    .bind(new Date(end).toISOString(), account.id)
    .run();
  const contract = { ...subscription(id, account.ref), created: start / 1000 };
  const first = {
    ...invoice("in_checkpoint_first", [line(id, start / 1000, paidUntil / 1000)]),
    billing_reason: "subscription_create",
  };
  const staleBridge = invoice("in_checkpoint_old", [line(id, paidUntil / 1000, resumed / 1000)]);
  const actual = invoice("in_checkpoint_new", [line(id, resumed / 1000, end / 1000)]);
  const cursors: Array<string | null> = [];
  let phase: "checkpoint" | "fail" | "recover" = "checkpoint";
  stripeReconciliationHttp((url) => {
    if (url.pathname !== "/v1/invoices") return Response.json(contract);
    const after = url.searchParams.get("starting_after");
    cursors.push(after);
    if (after === null) return Response.json(list([first], true));
    if (phase === "checkpoint") {
      now += subscriptionReconciliationBudgetMs;
      return Response.json(list([staleBridge], true));
    }
    if (phase === "fail") {
      if (after === first.id) return Response.json(list([staleBridge], true));
      return Response.json({ error: { type: "api_error" } }, { status: 503 });
    }
    return Response.json(list([actual]));
  });
  await new D1PaymentStore(db, config.correlationSecret).requestReconciliation(id, start);
  const reconciler = await verifiedPaymentReconciler();
  expect(await reconciler.reconcileSubscription(id)).toMatchObject({ failed: false, saved: null });
  expect(await savedProgress(id)).toMatchObject({ invoiceAfter: first.id });
  now = resumed;
  phase = "fail";
  expect(await reconciler.reconcileSubscription(id)).toMatchObject({ failed: true, saved: null });
  expect(await savedProgress(id)).toMatchObject({ invoiceAfter: first.id });
  phase = "recover";
  expect(await reconciler.reconcileSubscription(id)).toMatchObject({
    failed: false,
    saved: { pending: false },
  });
  expect(cursors).toEqual([null, first.id, first.id, staleBridge.id, first.id]);
  const response = await webRequest(supporterPath, { headers: account.headers }).response;
  expect(await response.json()).toMatchObject({
    active: true,
    firstPaidAt: new Date(start).toISOString(),
    supporterBadgeMonths: 0,
  });
});

test.each([0, 1])(
  "初照合が支払い済み期間の終端から %d ms 後なら猶予の証明に従う",
  async (delay) => {
    const id = "sub_badge_grace_boundary";
    const start = Date.parse("2032-01-31T00:20:30+09:00");
    const renewal = Date.parse("2032-02-29T00:20:30+09:00");
    const end = Date.parse("2032-03-31T00:20:30+09:00");
    let now = renewal + delay;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const account = await registered();
    await db
      .prepare("UPDATE session SET expiresAt=? WHERE userId=?")
      .bind(new Date(end + 86_400_000).toISOString(), account.id)
      .run();
    const contract = { ...subscription(id, account.ref), created: start / 1000 };
    const first = {
      ...invoice("in_grace_boundary_first", [line(id, start / 1000, renewal / 1000)]),
      billing_reason: "subscription_create",
    };
    const second = invoice("in_grace_boundary_second", [line(id, renewal / 1000, end / 1000)]);
    second.status_transitions.paid_at = (renewal + 2000) / 1000;
    const third = invoice("in_grace_boundary_third", [
      line(id, end / 1000, end / 1000 + 2_592_000),
    ]);
    const scenarios = [
      { at: renewal + delay, paid: [first], months: 1 },
      { at: renewal + 3000, paid: [second, first], months: 1 },
      { at: end + 1000, paid: [third, second, first], months: 2 },
    ];
    for (const [index, { at, paid, months }] of scenarios.entries()) {
      now = at;
      installStripe({ [id]: contract }, { [id]: paid });
      await completeEvent(subscriptionEvent(`evt_badge_grace_boundary_${index}`, id));
      const response = await webRequest(supporterPath, { headers: account.headers }).response;
      const value = await response.json<Record<string, unknown>>();
      expect(value).toMatchObject({ active: true });
      expect(value.supporterBadgeMonths).toBe(delay === 0 ? months : undefined);
    }
  },
);

test("7.5秒ずつかかる複数の明細ページを続きから読み、次世代の通知でも途中値を公開しない", async () => {
  const account = await paymentAccount();
  const id = "sub_many_line_pages";
  const start = Math.floor(Date.now() / 1000) - 500;
  const contract = subscription(id, account.ref);
  const original = invoice("in_previous", [line(id, start, start + 1000)]);
  installStripe({ [id]: contract }, { [id]: [original] });
  await completeEvent(subscriptionEvent("evt_before_large_invoice", id));
  const originalRow = {
    reconciled_gen: 1,
    paid_through_ms: (start + 1000) * 1000,
    first_paid_at_ms: start * 1000,
    status: "active",
  };

  let now = Date.now();
  let started = now;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const afters: string[] = [];
  installSlowLines(
    id,
    contract,
    original,
    start,
    (ms) => {
      if (now + ms > started + subscriptionReconciliationBudgetMs) {
        now = started + subscriptionReconciliationBudgetMs;
        throw Object.assign(new TypeError("Request timed out"), { code: "ETIMEDOUT" });
      }
      now += ms;
    },
    afters,
  );

  const reconciliation = await verifiedPaymentReconciler();
  await new D1PaymentStore(db, config.correlationSecret).requestReconciliation(id, now);
  const resume = async () => {
    started = now;
    return reconciliation.reconcileSubscription(id);
  };
  expect(await resume()).toEqual({ saved: null, failed: false });
  expect(await savedProgress(id)).toMatchObject({ generation: 2, invoice: { after: "il_2" } });
  expect(await subscriptionRow(id)).toMatchObject(originalRow);

  started = now;
  await completeEvent(
    subscriptionEvent("evt_during_large_invoice", id, "customer.subscription.updated"),
  );
  expect(await savedProgress(id)).toMatchObject({ generation: 3, invoice: { after: "il_2" } });
  expect(await subscriptionRow(id)).toMatchObject({ ...originalRow, requested_gen: 3 });

  expect(await resume()).toEqual({ saved: null, failed: false });
  expect(await savedProgress(id)).toMatchObject({ generation: 3, invoice: { after: "il_4" } });
  expect(await subscriptionRow(id)).toMatchObject(originalRow);
  expect(afters).toEqual(["il_0", "il_1", "il_0", "il_1", "il_2", "il_3", "il_4"]);

  for (let i = 0; i < 6; i++) {
    expect((await resume()).failed).toBe(false);
    if ((await subscriptionRow(id))?.reconciled_gen === 3) break;
  }
  expect(await subscriptionRow(id)).toMatchObject({
    reconciled_gen: 3,
    requested_gen: 3,
    paid_through_ms: (start + 2006) * 1000,
    first_paid_at_ms: start * 1000,
    status: "past_due",
    reconciliation_progress: null,
    attempts: 0,
  });
});

function installSlowLines(
  id: string,
  contract: ReturnType<typeof subscription>,
  original: ReturnType<typeof invoice>,
  start: number,
  spend: (ms: number) => void,
  afters: string[],
) {
  const large = invoice("in_large", [line(id, start + 1000, start + 2000, { id: "il_0" })], true);
  stripeReconciliationHttp((url) => {
    const after = url.searchParams.get("starting_after");
    if (url.pathname === "/v1/invoices") {
      spend(3_000);
      return Response.json(after === null ? list([large, original]) : list([original]));
    }
    if (url.pathname === "/v1/invoices/in_large/lines") {
      afters.push(after!);
      spend(7_500);
      const page = Number(after?.slice(3)) + 1;
      return Response.json(
        list([line(id, start + 1000, start + 2000 + page, { id: `il_${page}` })], page < 6),
      );
    }
    expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
    spend(2_000);
    return Response.json({ ...contract, status: "past_due" });
  });
}
