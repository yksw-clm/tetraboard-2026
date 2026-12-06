import { expect, test } from "vitest";
import { processDeletions } from "../src/flows/accountPurge/processDeletions";
import { db, env, paymentFixtures, stripeAccountId } from "./paymentFixtures";
import { registered } from "./supporterOperationFixtures";

paymentFixtures();

async function seedBadgeData(account: Awaited<ReturnType<typeof registered>>, kind?: string) {
  const subscription = `sub_${account.id}`;
  const now = Date.now();
  const interval = crypto.randomUUID();
  const customer = `cus_${account.id}`;
  await db.batch([
    db
      .prepare("INSERT INTO payment_accounts VALUES (?,?,?,?)")
      .bind(account.id, account.ref, customer, now),
    db
      .prepare("INSERT INTO payment_subscriptions (subscription_id,updated_at_ms) VALUES (?,?)")
      .bind(subscription, now),
    ...(!kind || kind === "history"
      ? [
          db
            .prepare(`INSERT INTO payment_badge_history
        (stripe_account_id,livemode,subscription_id,account_id,stripe_customer_id,price_id,
          database_id,database_opened_at_ms,generation,interval_id,start_ms,until_ms,grace_json)
        VALUES (?,0,?,?,?,'price_fixture',?,0,1,?,?,?,'[]')`)
            .bind(
              stripeAccountId,
              subscription,
              account.id,
              customer,
              env.OAUTH_WRITE_DB_ID,
              interval,
              now,
              now + 1000,
            ),
        ]
      : []),
    ...(!kind || kind === "permission"
      ? [
          db
            .prepare(`INSERT INTO supporter_badge_visibility
        (stripe_account_id,livemode,account_id,interval_id,revision,consent_version,selected_at_ms,database_id,database_opened_at_ms)
        VALUES (?,0,?,?,?,'2026-12-06',?,?,0)`)
            .bind(
              stripeAccountId,
              account.id,
              interval,
              crypto.randomUUID(),
              now,
              env.OAUTH_WRITE_DB_ID,
            ),
        ]
      : []),
    ...(!kind || kind === "periods"
      ? [
          db
            .prepare(`INSERT INTO payment_badge_periods
        (stripe_account_id,livemode,subscription_id,generation,scan_id,correlator,start_ms,end_ms,initial)
        VALUES (?,0,?,1,?,?,?,?,1)`)
            .bind(stripeAccountId, subscription, crypto.randomUUID(), account.ref, now, now + 1000),
        ]
      : []),
    db
      .prepare(`INSERT INTO payment_withdrawal_invoices
      (stripe_account_id,livemode,invoice_id,account_id,withdrawal_requested_at_ms,
        subscription_id,customer_id,price_id,paid_at_ms,amount_paid,observed_at_ms)
      VALUES (?,0,?,?,?,?,?,'price_fixture',?,480,?)`)
      .bind(stripeAccountId, `in_${account.id}`, account.id, now, subscription, customer, now, now),
  ]);
}

test.each(["history", "permission", "periods"])(
  "0081は旧Workerの退会完了を未回収の %s があれば保留し、新Workerで本人だけ回収する",
  async (kind) => {
    const owner = await registered();
    const other = await registered();
    await seedBadgeData(owner, kind);
    await seedBadgeData(other);
    await db
      .prepare(`INSERT INTO deleted_accounts (id,requested_at_ms,receipt_hash)
      VALUES (?,?,?)`)
      .bind(owner.id, Date.now(), crypto.randomUUID())
      .run();
    const old = await db
      .prepare(`UPDATE deleted_accounts SET completed_at_ms=?
      WHERE id=? AND completed_at_ms IS NULL`)
      .bind(Date.now(), owner.id)
      .run();
    expect(old.meta.changes).toBe(0);

    await processDeletions(env, owner.id);
    expect(
      await db
        .prepare("SELECT completed_at_ms FROM deleted_accounts WHERE id=?")
        .bind(owner.id)
        .first("completed_at_ms"),
    ).toEqual(expect.any(Number));
    const accounts = (table: string, column: string) =>
      db
        .prepare(`SELECT ${column} AS id FROM ${table} ORDER BY id`)
        .all<{ id: string }>()
        .then(({ results }) => results.map(({ id }) => id));
    expect(await accounts("payment_badge_history", "account_id")).toEqual([other.id]);
    expect(await accounts("supporter_badge_visibility", "account_id")).toEqual([other.id]);
    expect(await accounts("payment_badge_periods", "correlator")).toEqual([other.ref]);
    expect(await accounts("payment_withdrawal_invoices", "account_id")).toEqual(
      [owner.id, other.id].sort(),
    );
  },
);
