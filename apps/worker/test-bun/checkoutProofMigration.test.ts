import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

test("0076 は旧 Session の証明を引き継ぎ、accepted だけの契約と矛盾した証拠を要再照合にする", () => {
  const db = new Database(":memory:");
  const migrations = new URL("../migrations/", import.meta.url);
  const upgrade = "0076_checkout_consent_and_renewal_evidence.sql";
  try {
    for (const migration of readdirSync(migrations)
      .filter((name) => name.endsWith(".sql") && name < upgrade)
      .sort())
      db.exec(readFileSync(new URL(migration, migrations), "utf8"));
    db.exec(`INSERT INTO payment_stripe_accounts VALUES (1,'acct_previous',0,100);
      INSERT INTO payment_accounts VALUES ('owner','correlation','cus_owner',100),('mismatch','mismatch_ref','cus_other',100);
      INSERT INTO payment_checkout_attempts
        (id,account_id,correlator,confirmation_hash,offer_version,transfer_version,accepted_at_ms,origin,
          stripe_account_id,livemode,price_id,params_json,expires_at_ms,send_before_ms,first_sent_at_ms,holds_slot,state)
      VALUES
        ('attempt-old','owner','correlation',printf('%064d',1),'sandbox-2026-12-03-v1','sandbox-stripe-2026-12-03-v1',
          500,'https://fixture','acct_previous',0,'price_old','{}',1000,900,600,0,'complete'),
        ('attempt-bad','mismatch','mismatch_ref',printf('%064d',2),'sandbox-2026-12-03-v1','sandbox-stripe-2026-12-03-v1',
          500,'https://fixture','acct_previous',0,'price_old','{}',1000,900,600,0,'complete');
      INSERT INTO payment_checkout_sessions
        (session_id,attempt_id,account_id,correlator,stripe_account_id,livemode,customer_id,subscription_id,price_id,
          status,terms_consent,verified,requested_gen,reconciled_gen,expires_at_ms)
      VALUES
        ('cs_test_old','attempt-old','owner','correlation','acct_previous',0,'cus_owner','sub_old','price_old','complete','accepted',1,1,1,1000),
        ('cs_test_bad','attempt-bad','mismatch','mismatch_ref','acct_previous',0,'cus_bad','sub_bad','price_old','complete','accepted',1,1,1,1000);
      INSERT INTO payment_subscriptions
        (subscription_id,account_id,stripe_customer_id,match_state,status,paid_through_ms,member_until_ms,
          reconciled_at_ms,updated_at_ms,reconciled_price_id,checkout_consent)
      VALUES
        ('sub_old','owner','cus_owner','matched','active',50000,90000,10000,10000,'price_old','accepted'),
        ('sub_bad','mismatch','cus_bad','matched','active',50000,90000,10000,10000,'price_old','accepted'),
        ('sub_accepted_only','owner','cus_owner','matched','active',50000,90000,10000,10000,'price_old','accepted'),
        ('sub_legacy','owner','cus_owner','matched','active',50000,90000,10000,10000,'price_new','legacy');
      UPDATE payment_subscriptions SET reconciliation_progress='{"generation":0,"invoiceAfter":"in_checkpoint"}'
        WHERE subscription_id='sub_legacy';
    `);
    db.exec(readFileSync(new URL(upgrade, migrations), "utf8"));

    expect(
      db
        .query(
          "SELECT session_id,consent_offer_version FROM payment_checkout_sessions ORDER BY session_id",
        )
        .all(),
    ).toEqual([
      { session_id: "cs_test_bad", consent_offer_version: null },
      { session_id: "cs_test_old", consent_offer_version: "sandbox-2026-12-03-v1" },
    ]);
    expect(
      db
        .query(`SELECT subscription_id,checkout_consent,checkout_retry,requested_gen,member_until_ms,paid_through_ms
      FROM payment_subscriptions ORDER BY subscription_id`)
        .all(),
    ).toEqual([
      {
        subscription_id: "sub_accepted_only",
        checkout_consent: "unverified",
        checkout_retry: 1,
        requested_gen: 1,
        member_until_ms: null,
        paid_through_ms: 50000,
      },
      {
        subscription_id: "sub_bad",
        checkout_consent: "unverified",
        checkout_retry: 1,
        requested_gen: 1,
        member_until_ms: null,
        paid_through_ms: 50000,
      },
      {
        subscription_id: "sub_legacy",
        checkout_consent: "legacy",
        checkout_retry: 0,
        requested_gen: 1,
        member_until_ms: 90000,
        paid_through_ms: 50000,
      },
      {
        subscription_id: "sub_old",
        checkout_consent: "accepted",
        checkout_retry: 0,
        requested_gen: 0,
        member_until_ms: 90000,
        paid_through_ms: 50000,
      },
    ]);
    expect(
      db
        .query(
          "SELECT reconciliation_progress FROM payment_subscriptions WHERE subscription_id='sub_legacy'",
        )
        .get(),
    ).toEqual({ reconciliation_progress: null });
  } finally {
    db.close();
  }
});
