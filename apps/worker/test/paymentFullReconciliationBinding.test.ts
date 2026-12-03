import { hourMs, type ReconciliationCursor } from "@tetraboard/context-payments";
import { expect, test, vi } from "vitest";
import * as monthlyKpi from "../src/kpi/monthly";
import { readPaymentSummary } from "../src/adapters/payments/paymentStore";
import worker from "../src/worker";
import {
  adminAccount,
  adminPath,
  db,
  env,
  installStripe,
  invoice,
  line,
  list,
  paymentFixtures,
  priceId,
  stripeAccountId,
  stripeHttp,
  stripeReconciliationHttp,
  stripeRequestPaths,
  subscription,
  subscriptionRow,
  supporterPath,
  tableCount,
  webRequest,
} from "./paymentFixtures";

paymentFixtures();

const otherPrice = "price_other_sandbox";
const otherKey = "rk_test_other_fixture";
const alternateSandbox = { STRIPE_SECRET_KEY: otherKey, STRIPE_PRICE_ID: otherPrice };
const privateError = "private connection details";
const id = "sub_paid_after_backup";
const scheduledAt = Date.UTC(2026, 11, 3, 18);
type Admin = Awaited<ReturnType<typeof adminAccount>>;

function reconcile(admin: Admin, cursor: ReconciliationCursor, useAlternateSandbox = false) {
  return webRequest(
    adminPath,
    { method: "POST", headers: admin.headers, body: JSON.stringify(cursor) },
    useAlternateSandbox ? { ...admin.adminEnv, ...alternateSandbox } : admin.adminEnv,
  ).response;
}

function sandboxAnswer(url: URL, init?: RequestInit) {
  expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${otherKey}`);
  if (url.pathname === "/v1/account") return Response.json({ id: "acct_other" });
  if (url.pathname === `/v1/prices/${otherPrice}`)
    return Response.json({ id: otherPrice, livemode: false });
  expect(url.pathname).toBe("/v1/subscriptions");
  return Response.json(list([]));
}

function membership(admin: Admin) {
  return webRequest(supporterPath, { headers: { Cookie: admin.cookie } }).response.then((res) =>
    res.json(),
  );
}

async function expectRestoredTablesStillEmpty() {
  for (const table of ["payment_subscriptions", "payment_accounts", "payment_reconciliation_runs"])
    expect(await tableCount(table)).toBe(0);
}

test("全件照合の2ページ目が空のJSONを伴う503なら同じカーソルから再開する", async () => {
  const admin = await adminAccount();
  const a = subscription("sub_first_page");
  const b = subscription("sub_second_page");
  let unavailable = true;
  stripeReconciliationHttp((url) => {
    if (url.pathname === "/v1/subscriptions")
      return url.searchParams.get("starting_after") === a.id
        ? unavailable
          ? Response.json(list([]), { status: 503 })
          : Response.json(list([b]))
        : Response.json(list([a], true));
    if (url.pathname === "/v1/invoices") return Response.json(list([]));
    return Response.json(url.pathname.endsWith(a.id) ? a : b);
  });
  const start = { phase: "stripe", after: null } as const;
  expect(await (await reconcile(admin, start)).json()).toMatchObject({
    scanned: 1,
    failed: 1,
    listFailed: 1,
    nextCursor: start,
  });
  expect(await subscriptionRow(b.id)).toBeNull();
  unavailable = false;
  expect(await (await reconcile(admin, start)).json()).toMatchObject({
    scanned: 2,
    listFailed: 0,
    nextCursor: { phase: "known", after: null },
  });
  expect(await subscriptionRow(b.id)).toMatchObject({ requested_gen: 1, reconciled_gen: 1 });
});

test("別 sandbox の空一覧では復元を進めず、元の設定に戻すと支払い済み契約が復元される", async () => {
  const admin = await adminAccount();
  const start = Math.floor(Date.now() / 1000) - 100;
  const paid = invoice("in_paid_after_backup", [line(id, start, start + 1000)]);
  const contract = subscription(id, admin.ref);
  const before = await readPaymentSummary(db);
  const inactive = await membership(admin);
  expect(inactive).toMatchObject({ active: false });
  expect(await tableCount("payment_stripe_accounts")).toBe(1);
  const network = stripeHttp(sandboxAnswer);
  const stripe = { phase: "stripe", after: null } as const;
  const known = { phase: "known", after: null } as const;
  for (const cursor of [stripe, known, { ...stripe, after: id }, { ...known, after: id }]) {
    const response = await reconcile(admin, cursor, true);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: "Stripe の接続先が決済の記録と一致しません。",
    });
  }
  expect(stripeRequestPaths()).toEqual(
    Array.from({ length: 4 }, () => [`/v1/prices/${otherPrice}`, "/v1/account"]).flat(),
  );
  await expectRestoredTablesStillEmpty();
  expect(await readPaymentSummary(db)).toEqual(before);
  expect(await membership(admin)).toEqual(inactive);

  network.mockClear();
  installStripe({ [id]: contract }, { [id]: [paid] });
  expect(await (await reconcile(admin, stripe)).json()).toMatchObject({
    reconciled: 1,
    nextCursor: known,
    summary: { pending: 0, unmatchedOpen: 0 },
  });
  expect(await (await reconcile(admin, known)).json()).toMatchObject({
    reconciled: 1,
    nextCursor: null,
    summary: { pending: 0, unmatchedOpen: 0 },
  });
  expect(stripeRequestPaths().filter((path) => path === "/v1/account")).toHaveLength(2);
  expect(stripeRequestPaths().filter((path) => path === `/v1/prices/${priceId}`)).toHaveLength(2);
  const restored = await subscriptionRow(id);
  expect(restored).toMatchObject({
    requested_gen: 2,
    reconciled_gen: 2,
    paid_through_ms: (start + 1000) * 1000,
  });
  expect(await membership(admin)).toMatchObject({ active: true });

  stripeHttp(sandboxAnswer).mockClear();
  expect((await reconcile(admin, known, true)).status).toBe(409);
  expect(await subscriptionRow(id)).toEqual(restored);
  expect(await membership(admin)).toMatchObject({ active: true });
});

function stripeError(status: number) {
  return Response.json({ error: { type: "api_error", message: privateError } }, { status });
}

test.each([
  ["account", 401],
  ["account", 403],
  ["account", 503],
  ["account", "network"],
  ["price", 404],
  ["price", 503],
  ["price", "network"],
] as const)("Stripe の %s が %s なら全件照合を503で止める", async (endpoint, failure) => {
  const admin = await adminAccount();
  const before = await membership(admin);
  const summary = await readPaymentSummary(db);
  const failurePath = endpoint === "account" ? "/v1/account" : `/v1/prices/${priceId}`;
  stripeHttp((url) => {
    if (url.pathname === failurePath) {
      if (failure === "network") throw new Error(privateError);
      return stripeError(failure);
    }
    expect(url.pathname).toBe(`/v1/prices/${priceId}`);
    return Response.json({ id: priceId, livemode: false });
  });

  const response = await reconcile(admin, { phase: "stripe", after: null });
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ message: "Stripe の接続先を確認できませんでした。" });
  expect(stripeRequestPaths().at(-1)).toBe(failurePath);
  await expectRestoredTablesStillEmpty();
  expect(await readPaymentSummary(db)).toEqual(summary);
  expect(await membership(admin)).toEqual(before);
});

test("設定した価格のモードが記録と異なる場合は全件照合を409で止める", async () => {
  const admin = await adminAccount();
  stripeHttp((url) => {
    expect(url.pathname).toBe(`/v1/prices/${priceId}`);
    return Response.json({ id: priceId, livemode: true });
  });
  expect((await reconcile(admin, { phase: "known", after: null })).status).toBe(409);
  expect(stripeRequestPaths()).toEqual([`/v1/prices/${priceId}`]);
  await expectRestoredTablesStillEmpty();
});

test.each(
  (["mismatch", "unavailable"] as const).flatMap((failure) =>
    (["new", "active", "completed"] as const).map((state) => ({ failure, state })),
  ),
)(
  "定期処理は接続先が $failure のとき全件照合の状態 $state を進めない",
  async ({ failure, state }) => {
    vi.spyOn(monthlyKpi, "savePreviousMonthKpi").mockResolvedValue();
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const completedAt = state === "completed" ? scheduledAt - hourMs : null;
    if (state !== "new")
      await db
        .prepare(`INSERT INTO payment_reconciliation_runs
      (name, phase, cursor, started_at_ms, updated_at_ms, completed_at_ms)
      VALUES ('daily','known','sub_previous',?,?,?)`)
        .bind(scheduledAt - 24 * hourMs, scheduledAt - hourMs, completedAt)
        .run();
    const readRun = () => db.prepare("SELECT * FROM payment_reconciliation_runs").first();
    const before = await readRun();
    const bindings = failure === "mismatch" ? { ...env, ...alternateSandbox } : env;
    stripeHttp(
      failure === "mismatch"
        ? sandboxAnswer
        : (url) => {
            if (url.pathname === "/v1/account") return stripeError(503);
            expect(url.pathname).toBe(`/v1/prices/${priceId}`);
            return Response.json({ id: priceId, livemode: false });
          },
    );

    const scheduledTime = state === "active" ? scheduledAt + hourMs : scheduledAt;
    await expect(
      worker.scheduled({ scheduledTime } as ScheduledController, bindings),
    ).rejects.toThrow(/^Scheduled maintenance failed: payment-reconcile$/);
    expect(await readRun()).toEqual(before);
    expect(await tableCount("payment_subscriptions")).toBe(0);
    expect(stripeRequestPaths()).toEqual([`/v1/prices/${bindings.STRIPE_PRICE_ID}`, "/v1/account"]);
    expect(log).toHaveBeenCalledWith(
      "Scheduled maintenance",
      expect.objectContaining({ job: "payment-reconcile", status: "failed" }),
    );
    expect(log.mock.calls.some(([label]) => label === "Full payment reconciliation")).toBe(false);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(
      /acct_other|other_fixture|private connection details/,
    );
  },
);

test("定期全件照合は D1 の記録と環境のモードが異なると Stripe に接続せず失敗する", async () => {
  vi.spyOn(monthlyKpi, "savePreviousMonthKpi").mockResolvedValue();
  vi.spyOn(console, "info").mockImplementation(() => {});
  await db.prepare("UPDATE payment_stripe_accounts SET livemode=1 WHERE id=1").run();
  await expect(
    worker.scheduled({ scheduledTime: scheduledAt } as ScheduledController, env),
  ).rejects.toThrow(/^Scheduled maintenance failed: payment-reconcile$/);
  expect(fetch).not.toHaveBeenCalled();
  await expectRestoredTablesStillEmpty();
});
