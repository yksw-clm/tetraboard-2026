import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

test("0075 は 0074 の本人・同意・旧価格の証跡を保持し、欠落と重複だけを保留する", () => {
  const db = new Database(":memory:");
  const migrations = new URL("../migrations/", import.meta.url);
  const last = "0075_payment_review_evidence.sql";
  try {
    for (const migration of readdirSync(migrations)
      .filter((name) => name.endsWith(".sql") && name < last)
      .sort())
      db.exec(readFileSync(new URL(migration, migrations), "utf8"));
    db.exec(`INSERT INTO payment_stripe_accounts VALUES (1,'acct_retained',0,100);
      INSERT INTO payment_accounts VALUES
        ('account-old','old-ref','cus_old',100),
        ('account-no-terms','no-terms-ref','cus_no_terms',100),
        ('account-legacy','legacy-ref','cus_legacy',100);
      INSERT INTO payment_checkout_attempts
        (id,account_id,correlator,confirmation_hash,offer_version,transfer_version,accepted_at_ms,origin,
          stripe_account_id,livemode,price_id,params_json,expires_at_ms,send_before_ms,first_sent_at_ms,holds_slot,state)
      VALUES
        ('attempt-old','account-old','old-ref',printf('%064d',1),'sandbox-2026-12-03-v1','sandbox-stripe-2026-12-03-v1',
          500,'https://fixture','acct_retained',0,'price_old','{}',1000,900,600,0,'complete'),
        ('attempt-n','account-no-terms','no-terms-ref',printf('%064d',2),'sandbox-2026-12-03-v1','sandbox-stripe-2026-12-03-v1',
          500,'https://fixture','acct_retained',0,'price_new','{}',1000,900,600,0,'complete');
      INSERT INTO payment_checkout_sessions
        (session_id,attempt_id,account_id,correlator,stripe_account_id,livemode,customer_id,subscription_id,price_id,
          status,terms_consent,verified,requested_gen,reconciled_gen,issue,expires_at_ms)
      VALUES
        ('cs_test_old','attempt-old','account-old','old-ref','acct_retained',0,'cus_old','sub_old','price_old','complete','accepted',1,1,1,NULL,1000),
        ('cs_test_bad','attempt-n','account-no-terms','no-terms-ref','acct_retained',0,'cus_no_terms','sub_bad','price_new','complete',NULL,1,1,1,'missing_stripe_terms',1000),
        ('cs_test_other','attempt-n','account-no-terms','no-terms-ref','acct_retained',0,'cus_no_terms','sub_other','price_new','complete','accepted',1,1,1,NULL,1000);
      INSERT INTO payment_subscriptions
        (subscription_id,account_id,stripe_customer_id,match_state,status,paid_through_ms,first_paid_at_ms,member_until_ms,reconciled_at_ms,updated_at_ms)
      VALUES
        ('sub_old','account-old','cus_old','matched','active',50000,600,90000,10000,10000),
        ('sub_bad','account-no-terms','cus_no_terms','matched','canceled',50000,600,90000,10000,10000),
        ('sub_ambiguous','account-no-terms','cus_no_terms','matched','active',50000,1200,90000,10000,10000),
        ('sub_legacy','account-legacy','cus_legacy','matched','active',50000,300,90000,10000,10000);
    `);
    db.exec(readFileSync(new URL(last, migrations), "utf8"));
    expect(
      db
        .query(
          "SELECT subscription_id,checkout_consent,reconciled_price_id,member_until_ms,paid_through_ms FROM payment_subscriptions ORDER BY subscription_id",
        )
        .all(),
    ).toEqual([
      {
        subscription_id: "sub_ambiguous",
        checkout_consent: "pending",
        reconciled_price_id: null,
        member_until_ms: null,
        paid_through_ms: 50000,
      },
      {
        subscription_id: "sub_bad",
        checkout_consent: "unverified",
        reconciled_price_id: null,
        member_until_ms: null,
        paid_through_ms: 50000,
      },
      {
        subscription_id: "sub_legacy",
        checkout_consent: "legacy",
        reconciled_price_id: null,
        member_until_ms: 90000,
        paid_through_ms: 50000,
      },
      {
        subscription_id: "sub_old",
        checkout_consent: "accepted",
        reconciled_price_id: "price_old",
        member_until_ms: 90000,
        paid_through_ms: 50000,
      },
    ]);
    expect(
      db.query("SELECT reference FROM payment_purchase_review_evidence ORDER BY reference").all(),
    ).toEqual([
      { reference: "cs_test_bad" },
      { reference: "cs_test_other" },
      { reference: "sub_ambiguous" },
    ]);
  } finally {
    db.close();
  }
});
