import {
  subscriptionReconciliationBudgetMs,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import { paymentConfig } from "./config";
import {
  readPaymentOwner,
  connectSupporter,
  databaseNow,
  type SupporterConnection,
  type SupporterEnvironment,
} from "./supporterAccess";
import { completePaymentDeletionHandoff } from "./supporterHandoff";
import {
  reconcileWithdrawalInvoiceItem,
  scanWithdrawalInvoiceItems,
} from "./withdrawalInvoiceItems";
import { scanWithdrawalInvoice } from "./withdrawalInvoices";
import { reconcileWithdrawalPayment } from "./withdrawalRefunds";
import {
  claimWithdrawal,
  withdrawalWriteBoundary,
  WithdrawalStore,
  type WithdrawalWork,
} from "./withdrawalStore";
import { scanWithdrawalCustomer, stopAndScanWithdrawalContract } from "./withdrawalContracts";
import {
  scanWithdrawalSessions,
  stopWithdrawalSession,
  unresolvedCheckoutAttempt,
} from "./withdrawalCheckout";

function reconcileWork(
  store: WithdrawalStore,
  work: WithdrawalWork,
  correlator: string,
  budget: ReconciliationBudget,
) {
  switch (work.kind) {
    case "session_scan":
      return scanWithdrawalSessions(store, work, correlator, budget);
    case "session":
      return stopWithdrawalSession(store, work.target_id, budget);
    case "customer":
      return scanWithdrawalCustomer(store, work, correlator, budget);
    case "contract":
      return stopAndScanWithdrawalContract(store, work, correlator, budget);
    case "invoice_item_search":
      return scanWithdrawalInvoiceItems(store, work, correlator, budget);
    case "invoice_item":
      return reconcileWithdrawalInvoiceItem(store, work, correlator, budget);
    case "invoice":
      return scanWithdrawalInvoice(store, work, correlator, budget);
    case "payment":
      return reconcileWithdrawalPayment(store, work, correlator, budget);
  }
}

export async function reconcileSupporterWithdrawal(
  connection: SupporterConnection,
  accountId: string,
  purpose: "open" | "restore" = "open",
) {
  const deadline = Date.now() + subscriptionReconciliationBudgetMs;
  const budget = { remainingMs: () => deadline - Date.now() };
  const boundary = withdrawalWriteBoundary(connection, purpose);
  const owner = await readPaymentOwner(
    connection.db,
    accountId,
    connection.config.correlationSecret,
  );
  let steps = 0;
  // The first read of a new Stripe object can enqueue a newer withdrawal generation.
  for (let acquisition = 0; acquisition < 5 && budget.remainingMs() > 0; acquisition++) {
    const lease = await claimWithdrawal(connection, accountId, boundary);
    if (!lease) return;
    const store = new WithdrawalStore(connection, lease, boundary);
    try {
      if (!owner.valid) {
        await store.holdOwnership();
        return;
      }
      await store.seed(owner.correlator);
      for (; steps < 45 && budget.remainingMs() > 0; steps++) {
        const work = await store.next();
        if (!work) break;
        try {
          await store.record(work, await reconcileWork(store, work, owner.correlator, budget));
        } catch {
          await store.defer(work);
        }
      }
      if (!(await store.current())) continue;
      if (await unresolvedCheckoutAttempt(store)) {
        await store
          .prepare(`UPDATE payment_withdrawal_work SET next_attempt_at_ms=MIN(next_attempt_at_ms,${databaseNow}+300000)
          WHERE ${store.scope()} AND kind='session_scan' AND ${store.gate}`)
          .run();
        return;
      }
      await completePaymentDeletionHandoff(
        connection.db,
        accountId,
        lease.requestedAtMs,
        lease.generation,
        lease.token,
        boundary,
      );
      return;
    } finally {
      await store.release(!owner.valid);
    }
  }
}

export async function startSupporterWithdrawal(env: SupporterEnvironment, accountId: string) {
  try {
    if (!paymentConfig(env) || env.PAYMENT_ACCOUNT_SETUP_ID) return;
    const pending = await env.APP_DB.prepare(`SELECT 1 FROM payment_deletion_handoff
      WHERE account_id=? AND next_attempt_at_ms<=${databaseNow}`)
      .bind(accountId)
      .first();
    if (!pending) return;
    const connection = await connectSupporter(env);
    if (connection) await reconcileSupporterWithdrawal(connection, accountId);
  } catch {
    console.info("Supporter withdrawal", { pending: 1 });
  }
}

export async function maintainSupporterWithdrawals(env: SupporterEnvironment) {
  if (env.PAYMENT_ACCOUNT_SETUP_ID) return;
  const { results } = await env.APP_DB.prepare(`SELECT h.account_id FROM payment_deletion_handoff h
    JOIN deleted_accounts d ON d.id=h.account_id AND d.requested_at_ms=h.requested_at_ms
    WHERE next_attempt_at_ms<=${databaseNow} AND lease_until_ms<=${databaseNow}
    ORDER BY next_attempt_at_ms,account_id LIMIT 5`).all<{ account_id: string }>();
  if (!results.length) return;
  const connection = await connectSupporter(env);
  if (!connection) throw new Error("Withdrawal connection unavailable");
  const attempts = await Promise.allSettled(
    results.map(({ account_id }) => reconcileSupporterWithdrawal(connection, account_id)),
  );
  if (attempts.some(({ status }) => status === "rejected"))
    throw new Error("Withdrawal reconciliation failed");
}
