import { applyD1Migrations } from "cloudflare:test";
import { env as bindings } from "cloudflare:workers";
import { beforeAll, expect, test } from "vitest";
import { env, signedRequest, stripeAccountId, webhookPath, webRequest } from "./paymentFixtures";

const { PAYMENT_WEBHOOK_BOUNDARY_TEST_DB: db, TEST_MIGRATIONS } = bindings as typeof bindings & {
  PAYMENT_WEBHOOK_BOUNDARY_TEST_DB: D1Database;
  TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
};

beforeAll(async () => {
  await applyD1Migrations(db, TEST_MIGRATIONS);
  await db
    .prepare("INSERT INTO payment_stripe_accounts VALUES(1,?,0,1)")
    .bind(stripeAccountId)
    .run();
});

async function post(type: string, id: string, object: Record<string, unknown>, database = db) {
  const signed = await signedRequest({ type, id, livemode: false, data: { object } });
  return await webRequest(
    webhookPath,
    {
      method: "POST",
      body: signed.body,
      headers: { "Stripe-Signature": signed.signature },
    },
    { ...env, APP_DB: database },
  ).response;
}

test("復元先 ID が一致する場合だけ受領し、同じイベントで照合を重複予約しない", async () => {
  const event = { id: "sub_webhook_restored", customer: "cus_restore", metadata: {} };
  await db
    .prepare(
      "UPDATE oauth_write_boundary SET phase='restoring',database_id='copied-source' WHERE id=1",
    )
    .run();
  expect((await post("customer.subscription.updated", "evt_restored", event)).status).toBe(503);
  expect(await db.prepare("SELECT 1 FROM payment_webhook_events").first()).toBeNull();
  await db
    .prepare("UPDATE oauth_write_boundary SET database_id=? WHERE id=1")
    .bind(env.OAUTH_WRITE_DB_ID)
    .run();
  // Stripe fetch is intentionally unavailable here. Receipt and reconciliation request still commit.
  expect((await post("customer.subscription.updated", "evt_restored", event)).status).toBe(200);
  expect((await post("customer.subscription.updated", "evt_restored", event)).status).toBe(200);
  expect(
    await db.prepare("SELECT requested_gen FROM payment_subscriptions").first("requested_gen"),
  ).toBe(1);
  await db.batch([
    db.prepare("DELETE FROM payment_webhook_events"),
    db.prepare("DELETE FROM payment_subscriptions"),
    db.prepare("UPDATE oauth_write_boundary SET phase='open',opened_at_ms=0 WHERE id=1"),
  ]);
});

test("事前 SELECT が成功した直後に元 DB が凍結すると全経路が 503 になり再照合も保存しない", async () => {
  const onRead = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const paths = [
    ["refund.failed", "evt_refund_race", { id: "re_restore_race", charge: "ch_restore_race" }],
    [
      "checkout.session.completed",
      "evt_checkout_race",
      { id: "cs_test_restore_race", subscription: "sub_restore_race" },
    ],
    [
      "invoice.paid",
      "evt_invoice_race",
      {
        id: "in_restore_race",
        parent: { subscription_details: { subscription: "sub_restore_race" } },
      },
    ],
    ["customer.subscription.updated", "evt_contract_race", { id: "sub_restore_race" }],
  ] as const;
  let reads = 0;
  const afterPreflight = new Proxy(db, {
    get(target, key) {
      if (key !== "prepare") {
        const field: unknown = Reflect.get(target, key);
        return typeof field === "function" ? field.bind(target) : field;
      }
      return (sql: string) => {
        const statement = target.prepare(sql);
        if (!sql.includes("phase IN ('draining','sealed')")) return statement;
        return new Proxy(statement, {
          get(inner, member) {
            if (member !== "first") return Reflect.get(inner, member);
            return async () => {
              const result = await inner.first();
              expect(result).toBeNull();
              if (++reads === paths.length) onRead.resolve();
              await resume.promise;
              return result;
            };
          },
        });
      };
    },
  });
  const pending = Promise.all(
    paths.map(([type, id, object]) => post(type, id, object, afterPreflight)),
  );
  try {
    await onRead.promise;
    await db
      .prepare(`UPDATE oauth_write_boundary SET phase='draining',opened_at_ms=NULL,
      closed_at_ms=CAST(unixepoch('now','subsec')*1000 AS INTEGER) WHERE id=1`)
      .run();
  } finally {
    resume.resolve();
  }
  expect((await pending).map(({ status }) => status)).toEqual([503, 503, 503, 503]);
  await db
    .prepare(`UPDATE oauth_write_boundary SET phase='sealed',
    sealed_at_ms=CAST(unixepoch('now','subsec')*1000 AS INTEGER) WHERE id=1`)
    .run();
  expect((await post(...paths[0])).status).toBe(503);
  for (const table of [
    "payment_webhook_events",
    "payment_checkout_sessions",
    "payment_subscriptions",
  ]) {
    expect(await db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).first()).toBeNull();
  }
});
