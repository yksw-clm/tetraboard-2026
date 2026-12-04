import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

test("0077 は旧受付票の時刻とハッシュを保ち、決済履歴がある退会だけを再照合に載せる", () => {
  using db = new Database(":memory:");
  const folder = new URL("../migrations/", import.meta.url);
  const upgrade = "0077_withdrawal_payments.sql";
  for (const name of readdirSync(folder)
    .filter((name) => name.endsWith(".sql") && name < upgrade)
    .sort())
    db.exec(readFileSync(new URL(name, folder), "utf8"));

  db.exec(`INSERT INTO deleted_accounts(id,requested_at_ms,completed_at_ms,receipt_hash)
    VALUES ('no_purchase',1101,1710,'no_purchase_hash'),('handoff',2202,1810,'handoff_hash'),
    ('historical',3303,1910,'historical_hash');
    INSERT INTO payment_deletion_handoff(account_id,requested_at_ms,updated_at_ms,requested_gen,completed_gen)
    VALUES ('handoff',2202,2010,4,4);
    INSERT INTO payment_subscriptions(subscription_id,account_id,status,updated_at_ms)
    VALUES ('sub_old','historical','active',6010);
  `);
  const receipts = () =>
    db
      .query(
        "SELECT id,requested_at_ms,completed_at_ms,receipt_hash FROM deleted_accounts ORDER BY id",
      )
      .all();
  const before = receipts();

  db.exec(readFileSync(new URL(upgrade, folder), "utf8"));

  expect(receipts()).toEqual(before);
  expect(
    db
      .query(`SELECT account_id,requested_at_ms,requested_gen,completed_gen
    FROM payment_deletion_handoff ORDER BY account_id`)
      .all(),
  ).toEqual([
    { account_id: "handoff", requested_at_ms: 2202, requested_gen: 4, completed_gen: 0 },
    { account_id: "historical", requested_at_ms: 3303, requested_gen: 1, completed_gen: 0 },
  ]);
});
