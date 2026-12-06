import { expect, test, vi } from "vitest";
import { supporterBadgeConsentVersion, supporterBadgeVisibilitySchema } from "@tetraboard/protocol";
import { requestDeletion } from "../src/flows/accountPurge/requestDeletion";
import { profileIdFor } from "./avatarFrameFixtures";
import {
  adminAccount,
  completeEvent,
  db,
  env,
  installStripe,
  invoice,
  line,
  list,
  paymentFixtures,
  postEvent,
  stripeReconciliationHttp,
  subscription,
  subscriptionEvent,
  supporterPath,
  verifiedPaymentReconciler,
  webRequest,
} from "./paymentFixtures";
import { fixtureEnv, offer, post, registered } from "./supporterOperationFixtures";

paymentFixtures();

const settingPath = "badge-visibility";
const start = Date.parse("2032-01-31T00:20:30+09:00");
const renewal = Date.parse("2032-02-29T00:20:30+09:00");
const end = Date.parse("2032-03-31T00:20:30+09:00");
const day = 86_400_000;
type Account = Awaited<ReturnType<typeof registered>>;

function paid(sub: string, id: string, from: number, to: number, paidAt = from, initial = false) {
  const data = invoice(id, [line(sub, from / 1000, to / 1000)]);
  return {
    ...data,
    billing_reason: initial ? "subscription_create" : "subscription_cycle",
    status_transitions: { ...data.status_transitions, paid_at: paidAt / 1000 },
  };
}

async function fixture(id: string, createdAt = start) {
  let nowMs = start;
  vi.spyOn(Date, "now").mockImplementation(() => nowMs);
  const account = await registered();
  await db
    .prepare("UPDATE session SET expiresAt=? WHERE userId=?")
    .bind(new Date(end + 10 * day).toISOString(), account.id)
    .run();
  const profileId = await profileIdFor(account.id);
  const publicPath = `/api/players/${profileId}/supporter-badge`;
  const contract = { ...subscription(id, account.ref), created: createdAt / 1000 };
  return {
    account,
    contract,
    profileId,
    publicPath,
    now: (time: number) => {
      nowMs = time;
    },
    first: paid(id, "in_create", start, renewal, start, true),
    async reconcile(key: string, invoices: ReturnType<typeof paid>[]) {
      installStripe({ [id]: contract }, { [id]: invoices });
      await completeEvent(subscriptionEvent(`evt_${key}`, id, "customer.subscription.updated"));
    },
  };
}

async function membership(account: Account) {
  const response = await webRequest(supporterPath, { headers: account.headers }).response;
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return response.json<Record<string, unknown>>();
}

async function setting(account: Account) {
  const response = await webRequest(`${supporterPath}/${settingPath}`, { headers: account.headers })
    .response;
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return supporterBadgeVisibilitySchema.parse(await response.json());
}

async function readPublic(path: string, settings = env, headers?: HeadersInit) {
  const response = await webRequest(path, { headers }, settings).response;
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return response.json();
}

async function select(account: Account, enabled: boolean) {
  const { intervalId, revision, viewerRef } = await setting(account);
  return { intervalId, revision, viewerRef, enabled, consentVersion: supporterBadgeConsentVersion };
}

test("全件照合の0は明示して公開され、同じ連続区間の設定と資格が競合しても古い書き込みを拒む", async () => {
  const f = await fixture("sub_badge_visibility");
  await f.reconcile("badge_initial", [f.first]);
  expect(await membership(f.account)).toMatchObject({
    supporterBadgeMonths: 0,
    firstPaidAt: new Date(start).toISOString(),
  });
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  const on = await select(f.account, true);
  const other = await registered();
  expect(on.intervalId).toEqual(expect.any(String));
  expect((await post(f.account, settingPath, on, env, "https://elsewhere.example")).status).toBe(
    403,
  );
  expect((await post(other, settingPath, on)).status).toBe(409);
  expect((await post(f.account, settingPath, on)).status).toBe(204);
  expect(await readPublic(f.publicPath)).toEqual({ months: 0 });
  expect(await readPublic(f.publicPath, env, other.headers)).toEqual({ months: 0 });
  expect(
    await readPublic(f.publicPath, { ...env, PAYMENT_ACCOUNT_SETUP_ID: "acct_setup" }),
  ).toEqual({ months: null });
  expect(
    await readPublic(f.publicPath, {
      ...env,
      APP_ORIGIN: "https://tetraboard.net",
      STRIPE_SECRET_KEY: "sk_live_fixture",
    }),
  ).toEqual({ months: null });
  expect(await readPublic(`/api/players/${crypto.randomUUID()}/supporter-badge`)).toEqual({
    months: null,
  });

  f.now(renewal);
  expect(await readPublic(f.publicPath)).toEqual({ months: 1 });
  const off = await select(f.account, false);
  expect((await post(f.account, settingPath, off)).status).toBe(204);
  expect((await post(f.account, settingPath, on)).status).toBe(409);
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect(await membership(f.account)).toMatchObject({ supporterBadgeMonths: 1 });
  expect((await post(f.account, settingPath, await select(f.account, true))).status).toBe(204);
  expect(await requestDeletion(env, f.account.id, crypto.randomUUID())).toBe(true);
  await f.reconcile("badge_after_deletion", [
    paid(f.contract.id, "in_renew", renewal, end),
    f.first,
  ]);
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect((await post(f.account, settingPath, on)).status).toBe(401);
  expect(
    await db
      .prepare("SELECT COUNT(*) AS count FROM payment_badge_history WHERE account_id=?")
      .bind(f.account.id)
      .first("count"),
  ).toBe(0);
});

test("猶予内に確定した遅着更新は引き継ぎ、取得障害のあとも公開許可を保つ", async () => {
  const f = await fixture("sub_badge_grace");
  await f.reconcile("grace_start", [f.first]);
  expect((await post(f.account, settingPath, await select(f.account, true))).status).toBe(204);
  f.now(renewal + day + 2000);
  stripeReconciliationHttp((url) =>
    url.pathname === "/v1/invoices"
      ? Response.json({ error: { type: "api_error" } }, { status: 503 })
      : Response.json(f.contract),
  );
  await completeEvent(subscriptionEvent("evt_grace_offline", f.contract.id));
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect(await setting(f.account)).toMatchObject({ enabled: true, intervalId: null });
  const update = paid(f.contract.id, "in_grace_update", renewal, end, renewal + day);
  await f.reconcile("grace_late_observation", [update, f.first]);
  expect(await readPublic(f.publicPath)).toEqual({ months: 1 });
  expect(await setting(f.account)).toMatchObject({ enabled: true });
});

test("解約予約が猶予を取り消した後の支払いは、同じ許可で公開されない", async () => {
  const f = await fixture("sub_badge_short_grace");
  await f.reconcile("short_grace_start", [f.first]);
  const on = await select(f.account, true);
  expect((await post(f.account, settingPath, on)).status).toBe(204);
  f.now(renewal - 1);
  f.contract.cancel_at_period_end = true;
  await f.reconcile("short_grace_schedule", [f.first]);
  expect(await readPublic(f.publicPath)).toEqual({ months: 0 });
  f.now(renewal);
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  f.now(renewal + 2000);
  f.contract.cancel_at_period_end = false;
  await f.reconcile("short_grace_late", [
    paid(f.contract.id, "in_short_grace_update", renewal, end, renewal + 1000),
    f.first,
  ]);
  expect(await membership(f.account)).toMatchObject({ supporterBadgeMonths: 0 });
  expect(await setting(f.account)).toMatchObject({ enabled: false });
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect((await post(f.account, settingPath, on)).status).toBe(409);
});

test("確定した unpaid は走査の失敗中も非表示で、有効区間の復帰は新しい公開選択を要する", async () => {
  const f = await fixture("sub_badge_unpaid");
  await f.reconcile("badge_paid", [f.first]);
  expect((await post(f.account, settingPath, await select(f.account, true))).status).toBe(204);
  f.now(renewal + 2000);
  f.contract.status = "unpaid";
  stripeReconciliationHttp((url) =>
    url.pathname === "/v1/invoices"
      ? Response.json({ error: { type: "api_error" } }, { status: 503 })
      : Response.json(f.contract),
  );
  await completeEvent(subscriptionEvent("evt_badge_unpaid", f.contract.id));
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect(await setting(f.account)).toMatchObject({ enabled: false });
  f.now(renewal + 3000);
  f.contract.status = "active";
  await f.reconcile("badge_reactivated", [
    paid(f.contract.id, "in_reactivated", renewal, end),
    f.first,
  ]);
  expect(await membership(f.account)).toMatchObject({ active: true, supporterBadgeMonths: 0 });
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
});

test("同じ請求書内の離れた明細と、導入前の資格には買い物情報から0を補わない", async () => {
  const f = await fixture("sub_badge_historical", start - 365 * day);
  const later = paid(f.contract.id, "in_later_line", renewal, end);
  const earlier = line(f.contract.id, (start - day) / 1000, start / 1000, { id: "il_other" });
  const invoiceWithGap = {
    ...later,
    status_transitions: { ...later.status_transitions, paid_at: (start - day) / 1000 },
    lines: list([later.lines.data[0], earlier]),
  };
  f.now(start + 1000);
  await f.reconcile("badge_historical", [invoiceWithGap]);
  expect(await membership(f.account)).toMatchObject({
    active: true,
    firstPaidAt: new Date(start - day).toISOString(),
  });
  expect(await membership(f.account)).not.toHaveProperty("supporterBadgeMonths");
  expect(await readPublic(f.publicPath)).toEqual({ months: null });

  f.now(renewal);
  await f.reconcile("badge_historical_restart", [invoiceWithGap]);
  expect(await membership(f.account)).toMatchObject({ supporterBadgeMonths: 0 });
});

test("サンドボックスで選択した新しい提示版にだけバッジ特典を掲載する", async () => {
  const account = await registered();
  const old = await offer(account, fixtureEnv(account));
  const updated = await offer(account, {
    ...fixtureEnv(account),
    SUPPORTER_CHECKOUT_OFFER_VERSION: "sandbox-2026-12-06-v2",
  });
  expect(old.benefits).toEqual([]);
  expect(updated).toMatchObject({
    offerVersion: "sandbox-2026-12-06-v2",
    sale: "sandbox",
    action: "confirm",
    benefits: [expect.stringContaining("連続月数")],
  });
  expect(updated.summary).toEqual(old.summary);
  expect(updated.transferConsent).toEqual(old.transferConsent);
});

test("別契約では公開設定を取り直し、通常の部分返金・全額返金だけでは期間を変更しない", async () => {
  const f = await fixture("sub_badge_before_rejoin");
  f.contract.cancel_at_period_end = true;
  await f.reconcile("rejoin_older", [f.first]);
  const input = await select(f.account, true);
  expect((await post(f.account, settingPath, input)).status).toBe(204);
  const staleOn = await select(f.account, true);
  expect(await readPublic(f.publicPath)).toEqual({ months: 0 });

  f.now(renewal);
  const nextId = "sub_badge_after_rejoin";
  const next = { ...subscription(nextId, f.account.ref), created: renewal / 1000 };
  const payment = paid(nextId, "in_after_rejoin", renewal, end, renewal, true);
  installStripe({ [nextId]: next }, { [nextId]: [payment] });
  await completeEvent(subscriptionEvent("evt_badge_after_rejoin", nextId));
  expect(await membership(f.account)).toMatchObject({ supporterBadgeMonths: 0 });
  expect(await setting(f.account)).toMatchObject({ enabled: false });
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect((await post(f.account, settingPath, staleOn)).status).toBe(409);
  expect((await post(f.account, settingPath, await select(f.account, true))).status).toBe(204);
  expect(await readPublic(f.publicPath)).toEqual({ months: 0 });
  for (const [id, amountRefunded, refunded] of [
    ["partial", 240, false],
    ["full", 480, true],
  ] as const) {
    await completeEvent({
      id: `evt_badge_${id}`,
      type: "charge.refunded",
      livemode: false,
      data: {
        object: { id: "ch_badge_rejoin", amount: 480, amount_refunded: amountRefunded, refunded },
      },
    });
    expect(await readPublic(f.publicPath)).toEqual({ months: 0 });
  }
});

test("古い全件照合を再開しても、新しい要求で失った世代から公開を復活させない", async () => {
  const f = await fixture("sub_badge_old_generation");
  await f.reconcile("badge_generation_first", [f.first]);
  const staleOn = await select(f.account, true);
  expect((await post(f.account, settingPath, staleOn)).status).toBe(204);
  const oldPageStarted = Promise.withResolvers<void>();
  const releasePage = Promise.withResolvers<void>();
  let blocked = false;
  stripeReconciliationHttp(async (url) => {
    if (url.pathname !== "/v1/invoices") return Response.json(f.contract);
    if (!blocked) {
      blocked = true;
      oldPageStarted.resolve();
      await releasePage.promise;
    }
    return Response.json(list([f.first]));
  });
  const old = await postEvent(subscriptionEvent("evt_badge_old_generation", f.contract.id));
  expect((await old.response).status).toBe(200);
  await oldPageStarted.promise;
  f.contract.status = "unpaid";
  try {
    await completeEvent(subscriptionEvent("evt_badge_new_generation", f.contract.id));
    expect(await readPublic(f.publicPath)).toEqual({ months: null });
    expect((await post(f.account, settingPath, staleOn)).status).toBe(409);
  } finally {
    releasePage.resolve();
    await old.settled();
  }
  expect(await membership(f.account)).toMatchObject({ active: false });
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect(await setting(f.account)).toMatchObject({ enabled: false });
});

test("初回有効支払は開始前に数えず、無料の初回から翌サイクルの有額支払に切り替わっても数える", async () => {
  const f = await fixture("sub_badge_free");
  await f.reconcile("free_first", [{ ...f.first, amount_paid: 0 }]);
  expect(await membership(f.account)).not.toHaveProperty("supporterBadgeMonths");
  f.now(renewal - 1000);
  await f.reconcile("free_then_paid", [
    paid(f.contract.id, "in_first_paid_cycle", renewal, end, renewal - 1000),
    { ...f.first, amount_paid: 0 },
  ]);
  expect(await membership(f.account)).not.toHaveProperty("supporterBadgeMonths");
  f.now(renewal);
  expect(await membership(f.account)).toMatchObject({ supporterBadgeMonths: 0 });
});

test("初回と更新を遅れて同時に初照合しても、接する支払いには初回の起点を使う", async () => {
  const f = await fixture("sub_badge_first_late");
  f.now(renewal + 1000);
  await f.reconcile("late_first_observation", [
    paid(f.contract.id, "in_already_paid", renewal, end),
    f.first,
  ]);
  expect(await membership(f.account)).toMatchObject({ supporterBadgeMonths: 1 });
});

test("猶予の短縮と、期限内に確定した更新を同時に取り込んでも旧公開許可が続く", async () => {
  const f = await fixture("sub_badge_renew_and_cancel");
  await f.reconcile("renew_and_cancel_first", [f.first]);
  expect((await post(f.account, settingPath, await select(f.account, true))).status).toBe(204);
  f.contract.cancel_at_period_end = true;
  f.now(renewal + 2000);
  await f.reconcile("renew_and_cancel_second", [
    paid(f.contract.id, "in_before_cancel", renewal, end, renewal + 1000),
    f.first,
  ]);
  expect(await membership(f.account)).toMatchObject({
    supporterBadgeMonths: 1,
    cancelAtPeriodEnd: true,
  });
  expect(await readPublic(f.publicPath)).toEqual({ months: 1 });
  f.now(end);
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
});

test("先払いを期間開始前に再送・再照合しても開始時刻に0を表示する", async () => {
  const f = await fixture("sub_badge_prepaid", start - 20_000);
  const advance = paid(f.contract.id, "in_prepaid", start, renewal, start - 10_000, true);
  f.now(start - 10_000);
  await f.reconcile("badge_prepay_first", [advance]);
  f.now(start - 1000);
  await f.reconcile("badge_prepay_second", [advance]);
  await f.reconcile("badge_prepay_second", [advance]);
  expect(await membership(f.account)).not.toHaveProperty("supporterBadgeMonths");
  f.now(start);
  expect(await membership(f.account)).toMatchObject({ supporterBadgeMonths: 0 });
});

test("照合キーの喪失を確定すると同じ契約が再び照合できても公開は復活しない", async () => {
  const f = await fixture("sub_badge_owner_loss");
  await f.reconcile("badge_original_owner", [f.first]);
  const staleOn = await select(f.account, true);
  expect((await post(f.account, settingPath, staleOn)).status).toBe(204);
  f.now(start + 1000);
  f.contract.metadata = {};
  await f.reconcile("badge_owner_missing", [f.first]);
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect(await setting(f.account)).toMatchObject({ enabled: false });
  f.now(start + 2000);
  f.contract.metadata = { tb_ref: f.account.ref };
  await f.reconcile("badge_owner_returned", [f.first]);
  expect(await membership(f.account)).toMatchObject({ active: true, supporterBadgeMonths: 0 });
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect((await post(f.account, settingPath, staleOn)).status).toBe(409);
});

test("名目期間だけが重なる既存購入調査の間は保留し、確認後は新契約を本人のみに表示する", async () => {
  const f = await fixture("sub_badge_review_before");
  f.contract.cancel_at_period_end = true;
  await f.reconcile("review_before", [f.first]);
  expect((await post(f.account, settingPath, await select(f.account, true))).status).toBe(204);
  const oldOn = await select(f.account, true);
  expect(await readPublic(f.publicPath)).toEqual({ months: 0 });
  f.now(renewal + 1000);
  const nextId = "sub_badge_review_after";
  const next = { ...subscription(nextId, f.account.ref), created: renewal / 1000 };
  const payment = paid(nextId, "in_nominal_overlap", renewal - 1000, end, renewal + 1000, true);
  installStripe({ [nextId]: next }, { [nextId]: [payment] });
  await completeEvent(subscriptionEvent("evt_badge_overlap_review", nextId));
  expect(await membership(f.account)).toMatchObject({ active: true });
  expect(await membership(f.account)).not.toHaveProperty("supporterBadgeMonths");
  expect(await setting(f.account)).toMatchObject({ intervalId: null, enabled: false });
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
  expect((await offer(f.account)).action).toBe("review");

  const admin = await adminAccount();
  const reviewPath = "/api/admin/payments/purchase-review";
  const reviewRequest = (path: string, input: object) =>
    webRequest(
      reviewPath + path,
      {
        method: "POST",
        headers: admin.headers,
        body: JSON.stringify({ accountId: f.account.id, ...input }),
      },
      admin.adminEnv,
    ).response;
  const review = await reviewRequest("", {});
  expect(review.status).toBe(200);
  const { generation, evidence } = await review.json<{
    generation: number;
    evidence: Array<{ kind: string }>;
  }>();
  expect(evidence.map(({ kind }) => kind)).toEqual(
    expect.arrayContaining(["duplicate_invoice", "paid_contracts"]),
  );
  expect((await reviewRequest("/resolve", { generation, confirm: true })).status).toBe(200);
  expect(await membership(f.account)).toMatchObject({ active: true, supporterBadgeMonths: 0 });
  expect(await setting(f.account)).toMatchObject({
    intervalId: expect.any(String),
    enabled: false,
  });
  expect((await post(f.account, settingPath, oldOn)).status).toBe(409);
  expect(await readPublic(f.publicPath)).toEqual({ months: null });
});

test("明細証拠を持たない旧チェックポイントを同じ要求世代の先頭から照合し直す", async () => {
  const f = await fixture("sub_badge_old_checkpoint");
  const oldProgress = {
    generation: 1,
    invoiceAfter: f.first.id,
    invoicesComplete: true,
    paidThroughMs: renewal,
    firstPaidAtMs: start,
    invoice: null,
    accountAfter: null,
    accountCorrelator: null,
  };
  await db
    .prepare(`INSERT INTO payment_subscriptions
    (subscription_id,requested_gen,reconciliation_progress,updated_at_ms) VALUES (?,1,?,?)`)
    .bind(f.contract.id, JSON.stringify(oldProgress), start)
    .run();
  expect(await membership(f.account)).not.toHaveProperty("supporterBadgeMonths");
  installStripe({ [f.contract.id]: f.contract }, { [f.contract.id]: [f.first] });
  const reconciler = await verifiedPaymentReconciler();
  expect(await reconciler.reconcileSubscription(f.contract.id)).toMatchObject({ failed: false });
  expect(await membership(f.account)).toMatchObject({ supporterBadgeMonths: 0 });
  expect(
    vi.mocked(fetch).mock.calls.some(([url]) => new URL(String(url)).pathname === "/v1/invoices"),
  ).toBe(true);
});
