import { hourMs } from "@tetraboard/context-payments";
import { legalVersion } from "@tetraboard/protocol/privacy";
import { expect, test } from "vitest";
import { readD1SupporterMemberships } from "../src/adapters/payments/paymentMemberships";
import {
  completeEvent,
  db,
  env,
  installStripe,
  invoice,
  line,
  markDeleted,
  paymentAccount,
  paymentFixtures,
  signedRequest,
  subscription,
  subscriptionEvent,
  subscriptionRow,
  supporterPath,
  webhookPath,
  webRequest,
} from "./paymentFixtures";

paymentFixtures();

const disabled = { active: false, until: null, firstPaidAt: null, cancelAtPeriodEnd: false };
const viewerRef = expect.stringMatching(/^[A-Za-z0-9_-]{22}$/);

test("本人APIと文脈の読み取りが一致し、旧契約の終了後も再加入の期限を使う", async () => {
  const now = Date.now();
  const account = await paymentAccount();
  const a = "sub_before_rejoin",
    b = "sub_after_rejoin";
  const startB = Math.floor(now / 1000) - 100;
  const endB = startB + 1000;
  installStripe(
    {
      [a]: {
        ...subscription(a, account.ref),
        status: "canceled",
        ended_at: startB,
        cancel_at_period_end: true,
      },
      [b]: subscription(b, account.ref),
    },
    {
      [a]: [invoice("in_before_rejoin", [line(a, startB - 1000, startB)])],
      [b]: [invoice("in_after_rejoin", [line(b, startB, endB)])],
    },
  );
  await completeEvent(subscriptionEvent("evt_rejoin", b));
  await completeEvent(subscriptionEvent("evt_old_deleted", a, "customer.subscription.deleted"));
  const expected = {
    active: true,
    until: endB * 1000 + 24 * hourMs,
    firstPaidAt: startB * 1000,
    cancelAtPeriodEnd: false,
  };
  const membership = await readD1SupporterMemberships(db, [account.id, "missing-account"], now);
  expect(membership.get("missing-account")).toEqual(disabled);
  expect(membership.get(account.id)).toEqual(expected);
  expect(
    (await readD1SupporterMemberships(db, [account.id], expected.until)).get(account.id)?.active,
  ).toBe(false);
  const response = await webRequest(supporterPath, { headers: { Cookie: account.cookie } })
    .response;
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    ...expected,
    until: new Date(expected.until).toISOString(),
    firstPaidAt: new Date(expected.firstPaidAt).toISOString(),
    viewerRef,
  });
});

test("未設定とゲストは無効、未ログインと退会で失効したセッションは401", async () => {
  const account = await paymentAccount();
  const unconfigured = await webRequest(
    supporterPath,
    { headers: { Cookie: account.cookie } },
    { ...env, STRIPE_PRICE_ID: "" },
  ).response;
  expect(unconfigured.status).toBe(200);
  expect(await unconfigured.json()).toEqual({ ...disabled, viewerRef });
  const anonymous = await webRequest(supporterPath).response;
  expect(anonymous.status).toBe(401);
  expect(await anonymous.json()).toEqual({ message: "ログインしてください。" });

  const guest = await webRequest("/api/account/guest", {
    method: "POST",
    headers: { Origin: env.APP_ORIGIN, "X-Legal-Consent": legalVersion },
    body: JSON.stringify({ name: "決済ゲスト" }),
  }).response;
  expect(guest.status).toBe(201);
  const cookie = guest.headers.getSetCookie()[0].split(";")[0];
  const guestResponse = await webRequest(supporterPath, { headers: { Cookie: cookie } }).response;
  expect(guestResponse.status).toBe(200);
  expect(await guestResponse.json()).toEqual(disabled);

  await markDeleted(account.id);
  const deleted = await webRequest(supporterPath, { headers: { Cookie: account.cookie } }).response;
  expect(deleted.status).toBe(401);
});

test("退会受付は即時に読み取りを止め、照合結果と対応表を保持する", async () => {
  const account = await paymentAccount();
  const id = "sub_deleted_account";
  const start = Math.floor(Date.now() / 1000);
  installStripe(
    { [id]: subscription(id, account.ref) },
    { [id]: [invoice("in_deleted", [line(id, start, start + 100)])] },
  );
  await completeEvent(subscriptionEvent("evt_before_delete", id));
  expect(
    (await readD1SupporterMemberships(db, [account.id], Date.now())).get(account.id)?.active,
  ).toBe(true);
  await markDeleted(account.id);
  expect(await subscriptionRow(id)).toMatchObject({ match_state: "matched" });
  expect((await readD1SupporterMemberships(db, [account.id], Date.now())).get(account.id)).toEqual(
    disabled,
  );
  await completeEvent(subscriptionEvent("evt_after_delete", id));
  expect(await subscriptionRow(id)).toMatchObject({
    account_id: account.id,
    match_state: "deleted_account",
    member_until_ms: null,
  });
  expect(
    await db
      .prepare("SELECT account_id FROM payment_accounts WHERE account_id=?")
      .bind(account.id)
      .first("account_id"),
  ).toBe(account.id);
});

test("照合のアカウント読み取り後に退会しても保存で資格を止める", async () => {
  const account = await paymentAccount();
  const id = "sub_deleted_at_save";
  const start = Math.floor(Date.now() / 1000);
  installStripe(
    { [id]: subscription(id, account.ref) },
    { [id]: [invoice("in_deleted", [line(id, start, start + 100)])] },
  );
  const runBatch = db.batch.bind(db);
  const saveStatements = new WeakSet<D1PreparedStatement>();
  const proxy = new Proxy(db, {
    get(target, key) {
      if (key === "batch")
        return async (statements: D1PreparedStatement[]) => {
          if (statements.some((statement) => saveStatements.has(statement)))
            await markDeleted(account.id);
          return runBatch(statements);
        };
      if (key === "prepare")
        return (query: string) => {
          const statement = target.prepare(query);
          if (!query.includes("RETURNING match_state")) return statement;
          return {
            bind: (...values: unknown[]) => {
              const bound = statement.bind(...values);
              saveStatements.add(bound);
              return bound;
            },
          };
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const { body, signature } = await signedRequest(subscriptionEvent("evt_save", id));
  const hook = webRequest(
    webhookPath,
    {
      method: "POST",
      body,
      headers: { "Stripe-Signature": signature },
    },
    { ...env, APP_DB: proxy },
  );
  expect((await hook.response).status).toBe(200);
  await hook.settled();
  expect(await subscriptionRow(id)).toMatchObject({
    match_state: "deleted_account",
    member_until_ms: null,
  });
});
