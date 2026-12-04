import { expect, test } from "vitest";
import { maintainSupporterWithdrawals } from "../src/adapters/payments/supporterWithdrawal";
import { requestDeletion } from "../src/flows/accountPurge/requestDeletion";
import { db, env, markDeleted } from "./paymentFixtures";
import {
  activeContract,
  registered,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";
import { contractId, currentSec, status, stripeWithdrawal } from "./withdrawalFixtures";

supporterOperationFixtures();

test("所有関係が一致しない退会を再試行待ちに送り、後ろの正常な退会を止めない", async () => {
  for (let n = 0; n < 5; n++) {
    const id = `fixture_wrong_owner_${n}`;
    await markDeleted(id);
    await db.batch([
      db
        .prepare(
          "INSERT INTO payment_accounts (account_id,correlator,created_at_ms) VALUES (?,?,0)",
        )
        .bind(id, `wrong-correlator-${n}`),
      db
        .prepare(`INSERT INTO payment_deletion_handoff(account_id,requested_at_ms,updated_at_ms)
        SELECT id,requested_at_ms,requested_at_ms FROM deleted_accounts WHERE id=?`)
        .bind(id),
    ]);
  }
  const account = await registered();
  const stripe = stripeWithdrawal(account.ref, currentSec() - 20);
  await activeContract(account, contractId, Date.now());
  const receipt = crypto.randomUUID() + crypto.randomUUID();
  expect(await requestDeletion(env, account.id, receipt)).toBe(true);
  await db.batch([
    db
      .prepare("UPDATE deleted_accounts SET completed_at_ms=? WHERE id=?")
      .bind(Date.now(), account.id),
    db
      .prepare("UPDATE payment_deletion_handoff SET next_attempt_at_ms=1 WHERE account_id=?")
      .bind(account.id),
  ]);

  await maintainSupporterWithdrawals(env);
  expect(stripe.calls).toEqual([]);
  expect(
    await db
      .prepare(
        "SELECT COUNT(*) AS count FROM payment_withdrawal_work WHERE issue='account_ownership'",
      )
      .first("count"),
  ).toBe(5);
  await maintainSupporterWithdrawals(env);
  expect(stripe.contract).toBe("canceled");
  expect(await status(receipt)).toBe("complete");
});
