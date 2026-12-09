import {
  requireReconciliationBudget,
  type ReconciliationBudget,
} from "@tetraboard/context-payments";
import { reconcileCheckoutSlot } from "./checkoutStore";
import { queueCheckoutSession } from "./paymentOperationReceipts";
import { attemptSessionIds, operationRetryMs, type CheckoutAttempt } from "./checkoutStore";
import { checkoutSessionId, readCheckoutSession } from "./checkoutSessions";
import { databaseNow, type SupporterConnection } from "./supporterAccess";
import { sameAttemptEnvironment } from "./supporterCheckout";
import {
  nextPageAfter,
  stripeCheckoutAssociation,
  stripePage,
  stripeReadResponse,
} from "./stripeReads";

export async function recoverCheckoutAttempt(
  connection: SupporterConnection,
  attempt: CheckoutAttempt,
) {
  if (!sameAttemptEnvironment(connection, attempt)) return;
  const ids = (await attemptSessionIds(connection.db, attempt.id)).results;
  // Uncertain dispatches are scanned across all statuses even when a Session ID was already observed.
  if (
    attempt.first_sent_at_ms !== null &&
    (ids.length === 0 || attempt.scan_until !== null || ["open", "unknown"].includes(attempt.state))
  ) {
    await scanAttemptSessions(connection, attempt);
  } else if (attempt.first_sent_at_ms === null && attempt.expires_at_ms <= Date.now()) {
    // No dispatch ever acquired this reservation. Its old confirmation remains attached to this attempt.
    await connection.db
      .prepare(`UPDATE payment_checkout_attempts SET holds_slot=0,state='expired'
      WHERE id=? AND first_sent_at_ms IS NULL AND expires_at_ms<=${databaseNow}`)
      .bind(attempt.id)
      .run();
  }
  for (const row of ids) {
    await readCheckoutSession(connection, row.session_id);
  }
  await reconcileCheckoutSlot(connection, attempt);
}

async function scanAttemptSessions(connection: SupporterConnection, attempt: CheckoutAttempt) {
  const upper = attempt.scan_until ?? Math.ceil(Date.now() / 1000);
  const sessions = await listCheckoutRecoveryPage(
    connection,
    Math.max(0, Math.floor(attempt.accepted_at_ms / 1000) - 300),
    upper,
    attempt.scan_after,
  );
  const nextAfter = nextPageAfter(sessions);
  const statements = sessions.data
    .filter(
      (session) =>
        session.client_reference_id === attempt.correlator &&
        session.metadata?.tb_attempt === attempt.id &&
        checkoutSessionId.test(session.id),
    )
    .map((session) =>
      queueCheckoutSession(
        connection.db,
        session.id,
        connection.accountId,
        connection.livemode,
        false,
        attempt.id,
      ),
    );
  await connection.db.batch([
    ...statements,
    connection.db
      .prepare(`UPDATE payment_checkout_attempts SET
      scan_after=?1,scan_until=?2,next_attempt_at_ms=?3 WHERE id=?4 AND scan_after IS ?5 AND scan_until IS ?6`)
      .bind(
        nextAfter,
        nextAfter ? upper : null,
        Date.now() + operationRetryMs,
        attempt.id,
        attempt.scan_after,
        attempt.scan_until,
      ),
  ]);
}

export async function listCheckoutRecoveryPage(
  connection: SupporterConnection,
  lower: number,
  upper: number,
  after: string | null,
  budget?: ReconciliationBudget,
) {
  const page = stripeReadResponse(
    await connection.stripe.checkout.sessions.list(
      {
        created: { gte: lower, lte: upper },
        starting_after: after ?? undefined,
        limit: 100,
      },
      budget ? { timeout: Math.min(10_000, requireReconciliationBudget(budget)) } : undefined,
    ),
    stripePage(stripeCheckoutAssociation),
  );
  if (nextPageAfter(page) !== null && nextPageAfter(page) === after)
    throw new Error("Invalid Checkout pagination");
  return page;
}
