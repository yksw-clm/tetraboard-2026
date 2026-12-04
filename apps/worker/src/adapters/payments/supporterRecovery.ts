import { queueCheckoutSession } from "./paymentOperationReceipts";
import { restorationWriteBoundary } from "./withdrawalStore";
import { reconcileSupporterWithdrawal } from "./supporterWithdrawal";
import { configuredCheckoutOffer } from "./supporterOfferVersions";
import { checkoutSessionId, readCheckoutSession } from "./checkoutSessions";
import {
  nextPageAfter,
  stripeCheckoutAssociation,
  stripePage,
  stripeReadResponse,
} from "./stripeReads";
import { operationRetryMs, type CheckoutAttempt } from "./checkoutStore";
import { recoverCheckoutAttempt } from "./checkoutAttemptRecovery";
import { maintainSupporterCancellations } from "./supporterCancellation";
import {
  connectSupporter,
  databaseNow,
  stripeScope,
  supporterWritesAvailable,
  type SupporterConnection,
  type SupporterEnvironment,
} from "./supporterAccess";

export async function maintainSupporterOperations(env: SupporterEnvironment) {
  if (env.PAYMENT_ACCOUNT_SETUP_ID) return;
  const db = env.APP_DB;
  const now = Date.now();
  await db
    .prepare("DELETE FROM payment_checkout_confirmations WHERE expires_at_ms<=?")
    .bind(now)
    .run();
  const pending = await db
    .prepare(`SELECT 1 WHERE EXISTS(
    SELECT 1 FROM payment_checkout_sessions WHERE requested_gen>reconciled_gen AND next_attempt_at_ms<=?1)
    OR EXISTS(SELECT 1 FROM payment_checkout_attempts WHERE holds_slot=1 AND next_attempt_at_ms<=?1)
    OR EXISTS(SELECT 1 FROM payment_cancellation_requests WHERE
      (status='pending' OR (first_reflected_at_ms IS NOT NULL AND renewal_checked_at_ms IS NULL)) AND next_attempt_at_ms<=?1)`)
    .bind(now)
    .first();
  if (!pending) return;
  const connection = await connectSupporter(env);
  if (!connection) throw new Error("Supporter operation connection unavailable");
  const scope = stripeScope(connection);
  const sessions = await db
    .prepare(`SELECT session_id FROM payment_checkout_sessions WHERE
    stripe_account_id=?1 AND livemode=?2 AND requested_gen>reconciled_gen AND next_attempt_at_ms<=?3
    ORDER BY next_attempt_at_ms,session_id LIMIT 5`)
    .bind(...scope, now)
    .all<{ session_id: string }>();
  const attempts = await db
    .prepare(`SELECT * FROM payment_checkout_attempts WHERE holds_slot=1 AND stripe_account_id=?1
    AND livemode=?2 AND next_attempt_at_ms<=?3 ORDER BY next_attempt_at_ms,id LIMIT 5`)
    .bind(...scope, now)
    .all<CheckoutAttempt>();
  const reconciled = await Promise.allSettled(
    sessions.results.map(async ({ session_id }) => {
      await db
        .prepare("UPDATE payment_checkout_sessions SET next_attempt_at_ms=? WHERE session_id=?")
        .bind(Date.now() + operationRetryMs, session_id)
        .run();
      await readCheckoutSession(connection, session_id);
    }),
  );
  const recovered = await Promise.allSettled(
    attempts.results.map(async (attempt) => {
      await db
        .prepare("UPDATE payment_checkout_attempts SET next_attempt_at_ms=? WHERE id=?")
        .bind(Date.now() + operationRetryMs, attempt.id)
        .run();
      await recoverCheckoutAttempt(connection, attempt);
    }),
  );
  const canceled = await maintainSupporterCancellations(connection);
  const failed = [...reconciled, ...recovered, ...canceled].filter(
    ({ status }) => status === "rejected",
  ).length;
  if (failed) throw new Error("Supporter operation reconciliation failed");
}

type RecoveryRun = {
  upper_bound: number;
  lower_bound: number;
  cursor: string | null;
  phase: "stripe" | "known" | "withdrawals";
  completed_at_ms: number | null;
  expire_open: number;
  purpose: "restore" | "retire";
};

function recoveryRun(connection: SupporterConnection) {
  return connection.db
    .prepare(
      "SELECT * FROM payment_checkout_recovery WHERE id=1 AND stripe_account_id=? AND livemode=?",
    )
    .bind(...stripeScope(connection))
    .first<RecoveryRun>();
}

async function recoverySummary(connection: SupporterConnection) {
  return connection.db
    .prepare(`SELECT
    (SELECT COUNT(*) FROM payment_checkout_sessions WHERE stripe_account_id=?1 AND livemode=?2
      AND requested_gen>reconciled_gen) AS pending,
    (SELECT COUNT(*) FROM payment_checkout_sessions WHERE stripe_account_id=?1 AND livemode=?2
      AND issue IS NOT NULL AND issue<>'unrelated') AS review,
    (SELECT COUNT(*) FROM payment_checkout_sessions WHERE stripe_account_id=?1 AND livemode=?2 AND status='open'
      AND issue IS NOT 'unrelated') AS open,
    (SELECT COUNT(*) FROM payment_checkout_attempts WHERE stripe_account_id=?1 AND livemode=?2 AND holds_slot=1
      AND (state IN ('unknown','review') OR NOT EXISTS(SELECT 1 FROM payment_checkout_sessions s WHERE s.attempt_id=payment_checkout_attempts.id))) AS held,
    (SELECT COUNT(*) FROM payment_cancellation_requests WHERE stripe_account_id=?1 AND livemode=?2
      AND status='pending') AS cancellationsPending,
    (SELECT COUNT(*) FROM payment_cancellation_renewals r JOIN payment_cancellation_requests c ON c.id=r.request_id
      WHERE c.stripe_account_id=?1 AND c.livemode=?2) AS renewalsForReview,
    (SELECT COUNT(*) FROM payment_deletion_handoff WHERE requested_gen>completed_gen) AS withdrawalHandoffs,
    (SELECT COUNT(*) FROM payment_withdrawal_work WHERE stripe_account_id=?1 AND livemode=?2
      AND pending=1 AND issue IN ('same_second','payment_time_unknown','payment_time_conflict')) AS withdrawalReviews,
    (SELECT COUNT(*) FROM payment_withdrawal_refunds WHERE stripe_account_id=?1 AND livemode=?2
      AND status IN ('unknown','pending','requires_action')) AS withdrawalRefundsPending`)
    .bind(...stripeScope(connection))
    .first();
}

async function recoveryModeAvailable(
  connection: SupporterConnection,
  purpose: RecoveryRun["purpose"],
) {
  if (purpose === "retire") return supporterWritesAvailable(connection.env);
  return Boolean(
    await connection.db.prepare(`SELECT 1 WHERE ${restorationWriteBoundary(connection)}`).first(),
  );
}

export async function reconcileSupporterRecovery(
  connection: SupporterConnection,
  input: { start?: true; expireOpen?: boolean; delta?: boolean; purpose?: RecoveryRun["purpose"] },
) {
  const { db } = connection;
  let run = await recoveryRun(connection);
  const purpose = input.purpose ?? (input.start ? "restore" : (run?.purpose ?? "restore"));
  if (!(await recoveryModeAvailable(connection, purpose))) return null;
  if (run && run.completed_at_ms === null && run.purpose !== purpose) return null;
  if (input.start && (!run || run.completed_at_ms !== null)) {
    const lower = input.delta ? run?.upper_bound : 0;
    if (lower === undefined) return null;
    await db
      .prepare(`INSERT INTO payment_checkout_recovery
      (id,stripe_account_id,livemode,upper_bound,lower_bound,expire_open,purpose) VALUES (1,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET upper_bound=excluded.upper_bound,lower_bound=excluded.lower_bound,
        expire_open=excluded.expire_open,purpose=excluded.purpose,phase='stripe',cursor=NULL,completed_at_ms=NULL
      WHERE stripe_account_id=excluded.stripe_account_id AND livemode=excluded.livemode
        AND completed_at_ms IS NOT NULL`)
      .bind(
        ...stripeScope(connection),
        Math.floor(Date.now() / 1000),
        lower,
        Number(input.expireOpen === true || purpose === "retire"),
        purpose,
      )
      .run();
    run = await recoveryRun(connection);
  }
  if (!run) return null;
  if (run.completed_at_ms !== null)
    return { phase: "done", summary: await recoverySummary(connection) };
  if (run.phase === "stripe") await queueRecoveryPage(connection, run);
  else if (run.phase === "known") await reconcileKnownSession(connection, run);
  else await reconcileRestoredWithdrawal(connection, run);
  const current = await recoveryRun(connection);
  return {
    phase: current && current.completed_at_ms === null ? current.phase : "done",
    summary: await recoverySummary(connection),
  };
}

async function queueRecoveryPage(connection: SupporterConnection, run: RecoveryRun) {
  const { db, stripe } = connection;
  const page = stripeReadResponse(
    await stripe.checkout.sessions.list({
      created: { gte: run.lower_bound, lte: run.upper_bound },
      limit: 100,
      starting_after: run.cursor ?? undefined,
    }),
    stripePage(stripeCheckoutAssociation),
  );
  const after = nextPageAfter(page);
  const statements = page.data
    .filter(
      (session) =>
        checkoutSessionId.test(session.id) &&
        (session.client_reference_id?.startsWith("v1_") || session.metadata?.tb_attempt) &&
        session.livemode === connection.livemode,
    )
    .map((session) =>
      queueCheckoutSession(db, session.id, connection.accountId, connection.livemode),
    );
  await db.batch([
    ...statements,
    db
      .prepare(`UPDATE payment_checkout_recovery SET cursor=?1,phase=?2
      WHERE id=1 AND phase='stripe' AND upper_bound=?3 AND cursor IS ?4 AND completed_at_ms IS NULL`)
      .bind(after, after ? "stripe" : "known", run.upper_bound, run.cursor),
  ]);
}

async function reconcileKnownSession(connection: SupporterConnection, run: RecoveryRun) {
  const { db, stripe, env } = connection;
  // Also inspect IDs known only to the restored ledger, including Sessions associated with a Test Clock.
  const row = await db
    .prepare(`SELECT session_id FROM payment_checkout_sessions WHERE stripe_account_id=?1 AND livemode=?2
      AND session_id>?3 ORDER BY session_id LIMIT 1`)
    .bind(...stripeScope(connection), run.cursor ?? "")
    .first<{ session_id: string }>();
  if (row) {
    const observation = await readCheckoutSession(connection, row.session_id);
    if (!observation) return;
    const attempt = observation.attempt;
    const eligibleCurrentOffer =
      attempt &&
      attempt.offer_version === configuredCheckoutOffer(env, attempt.account_id)?.version;
    if (
      run.expire_open &&
      observation.verified &&
      observation.stripeSession.status === "open" &&
      (run.purpose === "restore" || !eligibleCurrentOffer) &&
      !(await db
        .prepare("SELECT 1 FROM payment_deletion_handoff WHERE account_id=?")
        .bind(observation.accountId)
        .first())
    ) {
      if (!(await recoveryModeAvailable(connection, run.purpose))) return;
      try {
        await stripe.checkout.sessions.expire(row.session_id);
      } catch {
        // A concurrent completion or lost response is resolved by the subsequent retrieve.
      }
      const current = await readCheckoutSession(connection, row.session_id);
      if (!current || current.stripeSession.status === "open") return;
    }
    if (observation.attempt) await recoverCheckoutAttempt(connection, observation.attempt);
  }
  if (
    !row &&
    run.purpose === "restore" &&
    (await db.prepare("SELECT 1 FROM payment_deletion_handoff LIMIT 1").first())
  ) {
    const boundary = restorationWriteBoundary(connection);
    await db.batch([
      db
        .prepare(`UPDATE payment_checkout_recovery SET phase='withdrawals',cursor=NULL WHERE id=1
        AND phase='known' AND upper_bound=?1 AND cursor IS ?2 AND completed_at_ms IS NULL
        AND ${boundary}`)
        .bind(run.upper_bound, run.cursor),
      db.prepare(`UPDATE payment_deletion_handoff SET
        requested_gen=requested_gen+1,lease_token=NULL,lease_until_ms=0,next_attempt_at_ms=0
        WHERE changes()=1 AND ${boundary}`),
    ]);
    return;
  }
  await db
    .prepare(`UPDATE payment_checkout_recovery SET cursor=?1,completed_at_ms=?2 WHERE id=1
      AND phase='known' AND upper_bound=?3 AND cursor IS ?4 AND completed_at_ms IS NULL`)
    .bind(row?.session_id ?? null, row ? null : Date.now(), run.upper_bound, run.cursor)
    .run();
}

async function reconcileRestoredWithdrawal(connection: SupporterConnection, run: RecoveryRun) {
  const { db } = connection;
  const row = await db
    .prepare(`SELECT account_id FROM payment_deletion_handoff
    WHERE account_id>? ORDER BY account_id LIMIT 1`)
    .bind(run.cursor ?? "")
    .first<{ account_id: string }>();
  if (row) {
    await reconcileSupporterWithdrawal(connection, row.account_id, "restore");
    const continuing = await db
      .prepare(`SELECT 1 FROM payment_deletion_handoff h
      JOIN deleted_accounts d ON d.id=h.account_id AND d.requested_at_ms=h.requested_at_ms
      WHERE h.account_id=? AND (next_attempt_at_ms<=${databaseNow} OR lease_until_ms>${databaseNow})`)
      .bind(row.account_id)
      .first();
    if (continuing) return;
  }
  await db
    .prepare(`UPDATE payment_checkout_recovery SET cursor=?1,completed_at_ms=?2 WHERE id=1
    AND phase='withdrawals' AND upper_bound=?3 AND cursor IS ?4 AND completed_at_ms IS NULL
    AND ${restorationWriteBoundary(connection)}`)
    .bind(row?.account_id ?? null, row ? null : Date.now(), run.upper_bound, run.cursor)
    .run();
}
