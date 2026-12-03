import {
  reconcileSubscription,
  startSubscriptionProgress,
  subscriptionReconciliationBudgetMs,
} from "@tetraboard/context-payments";
import { expect, test, vi } from "vitest";
import { paymentConfig } from "../src/adapters/payments/config";
import { D1PaymentStore } from "../src/adapters/payments/paymentStore";
import { paymentReconciliation } from "../src/adapters/payments/reconciliation";
import {
  db,
  env,
  invoice,
  line,
  list,
  paymentAccount,
  paymentFixtures,
  stripeHttp,
  subscription,
  subscriptionRow,
  supporterPath,
  webRequest,
} from "./paymentFixtures";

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
    const reconciliation = paymentReconciliation(db, config);
    await reconciliation.store.requestReconciliation(id, now);
    const read = async () =>
      (await webRequest(supporterPath, { headers: { Cookie: account.cookie } }).response).json();
    for (const expected of [
      { historyAfter: "in_newest", paidThroughMs: periods.until, firstPaidAtMs: start * 1000 },
      {
        historyAfter: "in_long",
        paidThroughMs: periods.until,
        firstPaidAtMs: (start - 500) * 1000,
      },
      { historyComplete: true, accountAfter: "!candidate_2000", firstPaidAtMs: periods.first },
    ]) {
      expect(await reconcileSubscription(reconciliation, id)).toEqual({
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
    expect(await reconcileSubscription(reconciliation, id)).toMatchObject({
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
    ).toEqual([null, "in_newest", "in_long", "in_long"]);
    expect(
      urls
        .filter((url) => url.pathname === "/v1/invoices/in_long/lines")
        .map((url) => url.searchParams.get("starting_after")),
    ).toEqual(["il_0", "il_1", "il_0", "il_1", "il_2"]);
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
  stripeHttp((url) => {
    const after = url.searchParams.get("starting_after");
    if (url.pathname === "/v1/invoices") {
      spend(3_000);
      if (after === null) return Response.json(list([newest, long], true));
      if (after === "in_newest") return Response.json(list([long], true));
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
  const progress = startSubscriptionProgress(null, first.generation, first);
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
  expect(await store.saveSubscription(id, first, snapshot, stale, expired)).toBeNull();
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
    newer,
    expired + 60_000,
  );
  expect(await store.saveSubscription(id, first, snapshot, stale, expired + 60_000)).toBeNull();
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
  stripeHttp((url, init) => {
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
  const reconciliation = paymentReconciliation(db, config);
  await reconciliation.store.requestReconciliation(id, now);
  expect(await reconcileSubscription(reconciliation, id)).toEqual({ saved: null, failed: false });
  expect(await savedProgress(id)).toMatchObject({
    historyAfter: paid.id,
    paidThroughMs: (start + 500) * 1000,
  });
  expect(await subscriptionRow(id)).toMatchObject({
    attempts: 0,
    next_attempt_at_ms: now + 60_000,
    reconciled_gen: 0,
    paid_through_ms: null,
  });
});
