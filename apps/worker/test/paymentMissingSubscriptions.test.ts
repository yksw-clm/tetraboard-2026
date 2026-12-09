import { expect, test, vi } from "vitest";
import { accountFixture } from "./accountFixtures";
import {
  adminAccount,
  completeEvent,
  db,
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
  subscriptionEvent,
  subscriptionRow,
  supporterPath,
  webRequest,
} from "./paymentFixtures";

paymentFixtures();
const pendingPath = "/api/admin/payments/pending";
const missingPath = "/api/admin/payments/subscriptions/missing";
const id = "sub_missing_recovery";
type Admin = Awaited<ReturnType<typeof adminAccount>>;
function request(
  admin: Admin,
  path: string,
  body?: unknown,
  headers = admin.headers,
  bindings = admin.adminEnv,
) {
  return webRequest(path, { method: "POST", headers, body: JSON.stringify(body) }, bindings)
    .response;
}

function confirmMissing(admin: Admin) {
  return request(admin, missingPath, { subscriptionId: id, confirm: true });
}

function stripeError(status: number, code: string) {
  const error = { type: "invalid_request_error", code, message: "private upstream details" };
  return Response.json({ error }, { status });
}

function missingError() {
  return stripeError(404, "resource_missing");
}

function installMissingVerification() {
  return stripeHttp((url) => {
    if (url.pathname === "/v1/account") return Response.json({ id: stripeAccountId });
    if (url.pathname === `/v1/prices/${priceId}`)
      return Response.json({ id: priceId, livemode: false });
    expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
    return missingError();
  });
}

async function confirmedSupporter() {
  const supporter = await knownSupporter();
  vi.spyOn(console, "info").mockImplementation(() => {});
  stripeReconciliationHttp(missingError);
  await completeEvent(subscriptionEvent("evt_before_confirmation", id));
  installMissingVerification();
  expect((await confirmMissing(supporter.admin)).status).toBe(200);
  return supporter;
}

async function knownSupporter() {
  const admin = await adminAccount();
  const start = Math.floor(Date.now() / 1000) - 500;
  const contract = subscription(id, admin.ref);
  const paid = invoice("in_missing_recovery", [line(id, start, start + 5000)]);
  installStripe({ [id]: contract }, { [id]: [paid] });
  await completeEvent(subscriptionEvent("evt_before_missing", id));
  return { admin, contract, paid };
}

async function membership(admin: Admin) {
  return (await webRequest(supporterPath, { headers: { Cookie: admin.cookie } }).response).json();
}

test("繰り返す消失エラーは運営者の確認まで pending に残り、復帰すれば再び通常の資格になる", async () => {
  const { admin, contract, paid } = await knownSupporter();
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  stripeReconciliationHttp((url) =>
    url.pathname === "/v1/subscriptions" ? Response.json(list([])) : missingError(),
  );
  await completeEvent(subscriptionEvent("evt_first_missing", id, "customer.subscription.updated"));
  expect(await (await admin.reconcile()).json()).toMatchObject({
    nextCursor: { phase: "known", after: null },
    summary: { pending: 1, missing: 0 },
  });
  expect(await (await admin.reconcile({ phase: "known", after: null })).json()).toMatchObject({
    nextCursor: null,
    failed: 1,
    summary: { pending: 1, missing: 0 },
  });
  expect(await (await request(admin, pendingPath)).json()).toEqual({
    subscriptions: [{ subscriptionId: id, last_error: "missing", attempts: 2 }],
    nextCursor: null,
  });
  expect(await membership(admin)).toMatchObject({ active: true });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(
    /sub_missing_recovery|private upstream details/,
  );

  const verification = installMissingVerification();
  verification.mockClear();
  const response = await confirmMissing(admin);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ confirmed: true });
  expect(stripeRequestPaths()).toEqual([
    `/v1/subscriptions/${id}`,
    `/v1/prices/${priceId}`,
    "/v1/account",
  ]);
  expect(await subscriptionRow(id)).toMatchObject({
    match_state: "missing",
    member_until_ms: null,
    requested_gen: 2,
    reconciled_gen: 2,
    last_error: null,
    missing_confirmed_at_ms: expect.any(Number),
    missing_confirmed_gen: 2,
    missing_confirmed_account_id: stripeAccountId,
    reconciliation_progress: null,
  });
  expect(await membership(admin)).toMatchObject({ active: false, until: null });
  expect(await (await request(admin, pendingPath)).json()).toMatchObject({ subscriptions: [] });
  verification.mockClear();
  expect(await (await admin.reconcile({ phase: "known", after: null })).json()).toMatchObject({
    scanned: 1,
    skipped: 1,
    reconciled: 0,
    nextCursor: null,
    summary: { pending: 0, missing: 1 },
  });
  expect(stripeRequestPaths()).toEqual([`/v1/prices/${priceId}`, "/v1/account"]);
  expect(await subscriptionRow(id)).toMatchObject({ requested_gen: 2, reconciled_gen: 2 });
  installStripe({ [id]: contract }, { [id]: [paid] });
  await completeEvent(
    subscriptionEvent("evt_restored_contract", id, "customer.subscription.updated"),
  );
  expect(await subscriptionRow(id)).toMatchObject({
    match_state: "matched",
    requested_gen: 3,
    reconciled_gen: 3,
    last_error: null,
    missing_confirmed_at_ms: null,
    missing_confirmed_gen: null,
    missing_confirmed_account_id: null,
  });
  expect(await membership(admin)).toMatchObject({ active: true });
});

test.each([
  ["subscription-401", 503],
  ["subscription-403", 503],
  ["subscription-500", 503],
  ["subscription-network", 503],
  ["subscription-other-404", 503],
  ["subscription-json404", 503],
  ["subscription-json503", 503],
  ["subscription-incomplete", 503],
  ["subscription-exists", 409],
  ["price-401", 503],
  ["price-403", 503],
  ["price-404", 503],
  ["price-500", 503],
  ["price-network", 503],
  ["price-mode", 409],
  ["account-401", 503],
  ["account-403", 503],
  ["account-500", 503],
  ["account-network", 503],
])("%s で確認を拒み、台帳と資格を変えない", async (scenario, expectedStatus) => {
  const { admin, contract } = await knownSupporter();
  vi.spyOn(console, "info").mockImplementation(() => {});
  stripeReconciliationHttp(missingError);
  await completeEvent(subscriptionEvent("evt_review_missing", id, "customer.subscription.updated"));
  const before = await subscriptionRow(id);
  expect(before).toMatchObject({ last_error: "missing" });

  stripeHttp((url) => {
    const side = url.pathname.startsWith("/v1/prices/")
      ? "price"
      : url.pathname === "/v1/account"
        ? "account"
        : "subscription";
    const [failingSide, failure] = scenario.split("-");
    if (side !== failingSide) {
      if (side === "price") return Response.json({ id: priceId, livemode: false });
      return missingError();
    }
    if (failure === "network") throw new Error("private upstream transport");
    if (failure === "mode") return Response.json({ id: priceId, livemode: true });
    if (failure === "exists") return Response.json(contract);
    if (failure === "incomplete") return Response.json({ id, livemode: false });
    if (failure === "json404") return Response.json({}, { status: 404 });
    if (failure === "json503") return Response.json({}, { status: 503 });
    if (failure === "other") return stripeError(404, "other_resource_error");
    return stripeError(Number(failure), "resource_missing");
  });
  const response = await confirmMissing(admin);
  expect(response.status).toBe(expectedStatus);
  expect(await response.text()).not.toMatch(/sub_missing_recovery|private upstream/);
  expect(await subscriptionRow(id)).toEqual(before);
  expect(await membership(admin)).toMatchObject({ active: true });
});

test.each([
  { status: 401, reason: "auth", endpoint: "contract" },
  { status: 403, reason: "auth", endpoint: "invoices" },
  { status: 404, reason: "other", endpoint: "invoices" },
  { status: 429, reason: "other", endpoint: "contract" },
  { status: 500, reason: "other", endpoint: "contract" },
])(
  "照合中の Stripe $endpoint $status を $reason に分類し、消失確認の対象外にする",
  async ({ status, reason, endpoint }) => {
    const { admin, contract } = await knownSupporter();
    vi.spyOn(console, "info").mockImplementation(() => {});
    const network = stripeReconciliationHttp((url) => {
      if (endpoint === "invoices" && url.pathname !== "/v1/invoices")
        return Response.json(contract);
      return stripeError(status, "resource_missing");
    });
    await completeEvent(
      subscriptionEvent("evt_failed_reconciliation", id, "customer.subscription.updated"),
    );
    expect(await (await request(admin, pendingPath)).json()).toMatchObject({
      subscriptions: [{ subscriptionId: id, last_error: reason, attempts: 1 }],
    });
    const before = await subscriptionRow(id);
    network.mockClear();
    expect((await confirmMissing(admin)).status).toBe(409);
    expect(network).not.toHaveBeenCalled();
    expect(await subscriptionRow(id)).toEqual(before);
    expect(await membership(admin)).toMatchObject({ active: true });
  },
);

test("消失確認には confirm と Google 管理者セッション、同一 Origin が必要", async () => {
  const { admin } = await knownSupporter();
  vi.spyOn(console, "info").mockImplementation(() => {});
  const network = stripeReconciliationHttp(missingError);
  await completeEvent(
    subscriptionEvent("evt_needs_confirmation", id, "customer.subscription.updated"),
  );
  const before = await subscriptionRow(id);
  const other = await accountFixture(true, undefined, db);
  network.mockClear();
  expect((await request(admin, missingPath, { subscriptionId: id })).status).toBe(400);
  expect((await request(admin, missingPath, { subscriptionId: id, confirm: false })).status).toBe(
    400,
  );
  for (const path of [pendingPath, missingPath]) {
    expect(
      (
        await request(
          admin,
          path,
          {},
          { ...admin.headers, Origin: "https://untrusted.example.test" },
        )
      ).status,
    ).toBe(403);
    expect((await request(admin, path, {}, other.headers)).status).toBe(403);
  }
  await db
    .prepare("UPDATE session SET loginProvider='discord' WHERE token=?")
    .bind(admin.token)
    .run();
  for (const path of [pendingPath, missingPath])
    expect((await request(admin, path, {})).status).toBe(403);
  expect(network).not.toHaveBeenCalled();
  expect(await subscriptionRow(id)).toEqual(before);
});

test("照合待ち一覧は100件で区切り、未確定の世代をカーソルの次から返す", async () => {
  const admin = await adminAccount();
  await db
    .prepare(`WITH RECURSIVE numbers(value) AS (
    VALUES(1) UNION ALL SELECT value+1 FROM numbers WHERE value<101
  )
  INSERT INTO payment_subscriptions (subscription_id, requested_gen, updated_at_ms)
  SELECT printf('sub_page%03d',value),1,1 FROM numbers`)
    .run();
  await db
    .prepare(`INSERT INTO payment_subscriptions (subscription_id, requested_gen, reconciled_gen, updated_at_ms, match_state, missing_confirmed_gen)
    VALUES ('sub_confirmed',2,2,1,'missing',2)`)
    .run();
  const first = await (
    await request(admin, pendingPath)
  ).json<{
    subscriptions: { subscriptionId: string }[];
    nextCursor: string | null;
  }>();
  expect(first.subscriptions).toHaveLength(100);
  expect(first.subscriptions[0]).toEqual({
    subscriptionId: "sub_page001",
    attempts: 0,
    last_error: null,
  });
  expect(first.nextCursor).toBe("sub_page100");
  expect(await (await request(admin, pendingPath, { after: first.nextCursor })).json()).toEqual({
    subscriptions: [{ subscriptionId: "sub_page101", attempts: 0, last_error: null }],
    nextCursor: null,
  });
  expect((await request(admin, pendingPath + "?after=sub_page100")).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});

test("Stripe 確認中に受付世代が進むと古い確認結果を破棄する", async () => {
  const { admin } = await knownSupporter();
  vi.spyOn(console, "info").mockImplementation(() => {});
  stripeReconciliationHttp(missingError);
  await completeEvent(
    subscriptionEvent("evt_before_verification", id, "customer.subscription.updated"),
  );
  stripeHttp(async (url) => {
    if (url.pathname === "/v1/account") return Response.json({ id: stripeAccountId });
    if (url.pathname !== `/v1/prices/${priceId}`) return missingError();
    await db
      .prepare(
        "UPDATE payment_subscriptions SET requested_gen=requested_gen+1 WHERE subscription_id=?",
      )
      .bind(id)
      .run();
    return Response.json({ id: priceId, livemode: false });
  });
  expect((await confirmMissing(admin)).status).toBe(409);
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 3,
    reconciled_gen: 1,
    last_error: "missing",
    match_state: "matched",
    missing_confirmed_at_ms: null,
    lease_token: null,
  });
  expect(await membership(admin)).toMatchObject({ active: true });
});

test("別 sandbox で単体取得が404でも、既存の消失待ちを誤って確認しない", async () => {
  const { admin } = await confirmedSupporter();
  const alternatePriceId = "price_other_sandbox";
  const bindings = {
    ...admin.adminEnv,
    STRIPE_SECRET_KEY: "rk_test_other_fixture",
    STRIPE_PRICE_ID: alternatePriceId,
  };
  stripeReconciliationHttp(missingError);
  await completeEvent(subscriptionEvent("evt_missing_again", id));
  const network = stripeHttp((url) => {
    if (url.pathname === "/v1/account") return Response.json({ id: "acct_other" });
    if (url.pathname === `/v1/prices/${alternatePriceId}`)
      return Response.json({ id: alternatePriceId, livemode: false });
    expect(url.pathname).toBe(`/v1/subscriptions/${id}`);
    return missingError();
  });
  const before = await subscriptionRow(id);
  expect(before).toMatchObject({
    requested_gen: 3,
    reconciled_gen: 2,
    last_error: "missing",
    missing_confirmed_account_id: stripeAccountId,
  });
  network.mockClear();
  const response = await request(
    admin,
    missingPath,
    { subscriptionId: id, confirm: true },
    admin.headers,
    bindings,
  );
  expect(response.status).toBe(409);
  expect(stripeRequestPaths()).toEqual([
    `/v1/subscriptions/${id}`,
    `/v1/prices/${alternatePriceId}`,
    "/v1/account",
  ]);
  expect(await subscriptionRow(id)).toEqual(before);
  expect(await membership(admin)).toMatchObject({ active: false });
});

test("再発見後の請求書取得が失敗した契約は pending に戻り、成功時に Stripe の資格を再確定する", async () => {
  const { admin, contract, paid } = await confirmedSupporter();
  stripeReconciliationHttp((url) => {
    if (url.pathname === "/v1/subscriptions") return Response.json(list([contract]));
    if (url.pathname === "/v1/invoices") return stripeError(500, "upstream");
    return Response.json(contract);
  });
  expect(await (await admin.reconcile()).json()).toMatchObject({
    nextCursor: { phase: "known", after: null },
    summary: { pending: 1, missing: 1 },
  });
  expect(await (await admin.reconcile({ phase: "known", after: null })).json()).toMatchObject({
    nextCursor: null,
    failed: 1,
    summary: { pending: 1, missing: 1 },
  });
  expect(await (await request(admin, pendingPath)).json()).toEqual({
    subscriptions: [{ subscriptionId: id, last_error: "other", attempts: 2 }],
    nextCursor: null,
  });
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 3,
    reconciled_gen: 2,
    missing_confirmed_gen: 2,
  });
  expect(await membership(admin)).toMatchObject({ active: false });
  installStripe({ [id]: contract }, { [id]: [paid] });
  await completeEvent(subscriptionEvent("evt_reappeared", id));
  expect(await subscriptionRow(id)).toMatchObject({
    requested_gen: 4,
    reconciled_gen: 4,
    match_state: "matched",
    last_error: null,
    missing_confirmed_gen: null,
    missing_confirmed_account_id: null,
  });
  expect(await membership(admin)).toMatchObject({ active: true });
});

test.each([
  { status: 404, reason: "missing" },
  { status: 403, reason: "auth" },
  { status: 500, reason: "other" },
])(
  "確認済みの契約が再発見され、単体取得が $status なら照合待ちに残る",
  async ({ status, reason }) => {
    const { admin, contract } = await confirmedSupporter();
    stripeReconciliationHttp((url) =>
      url.pathname === "/v1/subscriptions"
        ? Response.json(list([contract]))
        : stripeError(status, "resource_missing"),
    );
    expect(await (await admin.reconcile()).json()).toMatchObject({
      nextCursor: { phase: "known", after: null },
      failed: 1,
      summary: { pending: 1 },
    });
    expect(await (await admin.reconcile({ phase: "known", after: null })).json()).toMatchObject({
      nextCursor: null,
      skipped: 0,
      failed: 1,
      summary: { pending: 1, missing: 1 },
    });
    expect(await subscriptionRow(id)).toMatchObject({
      requested_gen: 3,
      reconciled_gen: 2,
      missing_confirmed_gen: 2,
      match_state: "missing",
      last_error: reason,
      member_until_ms: null,
    });
    expect(await (await request(admin, pendingPath)).json()).toMatchObject({
      subscriptions: [{ subscriptionId: id, last_error: reason }],
    });
    if (status !== 404) return;

    installMissingVerification();
    expect((await confirmMissing(admin)).status).toBe(200);
    expect(await subscriptionRow(id)).toMatchObject({
      requested_gen: 3,
      reconciled_gen: 3,
      missing_confirmed_gen: 3,
      missing_confirmed_account_id: stripeAccountId,
      last_error: null,
    });
    expect(await (await admin.reconcile({ phase: "known", after: null })).json()).toMatchObject({
      nextCursor: null,
      skipped: 1,
      summary: { pending: 0, missing: 1 },
    });
  },
);

test("記録したモードと環境が異なる場合は Stripe に接続せず消失確認を拒む", async () => {
  const { admin } = await knownSupporter();
  vi.spyOn(console, "info").mockImplementation(() => {});
  const network = stripeReconciliationHttp(missingError);
  await completeEvent(subscriptionEvent("evt_wrong_stripe_mode", id));
  const before = await subscriptionRow(id);
  await db.prepare("UPDATE payment_stripe_accounts SET livemode=1 WHERE id=1").run();
  network.mockClear();
  expect((await confirmMissing(admin)).status).toBe(409);
  expect(network).not.toHaveBeenCalled();
  expect(await subscriptionRow(id)).toEqual(before);
});
