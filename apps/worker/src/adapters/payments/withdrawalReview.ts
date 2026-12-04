import { databaseNow, stripeScope, type SupporterConnection } from "./supporterAccess";
import { restorationWriteBoundary, withdrawalWriteBoundary } from "./withdrawalStore";

type Review = {
  accountId: string;
  requestedAtMs: number;
  generation: number;
  paymentId: string;
  chargeId: string;
  paidAtMs: number;
  captureNotBeforeMs: number;
  amount: number;
  currency: string;
  decision: "before" | "after" | "unknown";
  evidenceRef: string;
};

export async function readWithdrawalReview(
  connection: SupporterConnection,
  accountId: string,
  after: string,
) {
  const { db } = connection;
  const handoff = await db
    .prepare(`SELECT h.requested_at_ms AS requestedAtMs,h.requested_gen AS generation,
    h.completed_gen AS completedGeneration
    FROM payment_deletion_handoff h JOIN deleted_accounts d ON d.id=h.account_id
      AND d.requested_at_ms=h.requested_at_ms WHERE h.account_id=?`)
    .bind(accountId)
    .first<{ requestedAtMs: number; generation: number; completedGeneration: number }>();
  if (!handoff) return null;
  const rows = await db
    .prepare(`SELECT target_id AS targetId,parent_id AS parentId,kind,issue,evidence
    FROM payment_withdrawal_work WHERE account_id=? AND requested_at_ms=? AND stripe_account_id=? AND livemode=?
      AND pending=1 AND kind||':'||target_id>? ORDER BY kind||':'||target_id LIMIT 101`)
    .bind(accountId, handoff.requestedAtMs, ...stripeScope(connection), after)
    .all<{
      targetId: string;
      parentId: string | null;
      kind: string;
      issue: string | null;
      evidence: string | null;
    }>();
  const items = rows.results.slice(0, 100).map((row) => ({
    ...row,
    evidence: row.evidence ? JSON.parse(row.evidence) : null,
  }));
  const last = items.at(-1);
  return {
    ...handoff,
    items,
    nextCursor: rows.results.length > 100 && last ? `${last.kind}:${last.targetId}` : null,
  };
}

export async function resolveWithdrawalReview(
  connection: SupporterConnection,
  input: Review,
  reviewerId: string,
) {
  const { db } = connection;
  const {
    accountId,
    requestedAtMs,
    generation,
    paymentId,
    chargeId,
    paidAtMs,
    captureNotBeforeMs,
    amount,
    currency,
    decision,
    evidenceRef,
  } = input;
  const [accepted] = await db.batch([
    db
      .prepare(`INSERT INTO payment_withdrawal_reviews (account_id,requested_at_ms,stripe_account_id,livemode,
      generation,payment_id,charge_id,paid_at_ms,amount,currency,decision,evidence_ref,reviewer_id,capture_not_before_ms,reviewed_at_ms)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,${databaseNow}
    FROM payment_withdrawal_work w JOIN payment_deletion_handoff h ON h.account_id=w.account_id
      AND h.requested_at_ms=w.requested_at_ms AND h.requested_gen=?5
    JOIN deleted_accounts d ON d.id=h.account_id AND d.requested_at_ms=h.requested_at_ms
    JOIN payment_stripe_accounts b ON b.id=1 AND b.account_id=?3 AND b.livemode=?4
    WHERE w.account_id=?1 AND w.requested_at_ms=?2 AND w.stripe_account_id=?3 AND w.livemode=?4
      AND w.kind='payment' AND w.target_id=?6 AND w.pending=1
      AND w.issue IN ('same_second','payment_time_unknown','payment_time_conflict')
      AND json_extract(w.evidence,'$.chargeId')=?7 AND json_extract(w.evidence,'$.paidAtMs')=?8
      AND json_extract(w.evidence,'$.amount')=?9 AND json_extract(w.evidence,'$.currency')=?10
      AND json_extract(w.evidence,'$.captureNotBeforeMs')=?14
      AND (${withdrawalWriteBoundary(connection, "open")} OR ${restorationWriteBoundary(connection)})
      ON CONFLICT DO NOTHING`)
      .bind(
        accountId,
        requestedAtMs,
        ...stripeScope(connection),
        generation,
        paymentId,
        chargeId,
        paidAtMs,
        amount,
        currency,
        decision,
        evidenceRef,
        reviewerId,
        captureNotBeforeMs,
      ),
    db
      .prepare(`UPDATE payment_deletion_handoff SET requested_gen=requested_gen+1,
      next_attempt_at_ms=0,updated_at_ms=${databaseNow}
      WHERE account_id=?1 AND requested_at_ms=?2 AND requested_gen=?3 AND changes()=1`)
      .bind(accountId, requestedAtMs, generation),
  ]);
  return accepted.meta.changes === 1;
}

export async function queueWithdrawalReview(
  connection: SupporterConnection,
  input: { accountId: string; requestedAtMs: number; generation: number },
) {
  const restoration = restorationWriteBoundary(connection);
  return connection.db
    .prepare(`UPDATE payment_deletion_handoff AS h
    SET requested_gen=requested_gen+1,next_attempt_at_ms=0,updated_at_ms=${databaseNow}
    WHERE h.account_id=?1 AND h.requested_at_ms=?2 AND h.requested_gen=?3
      AND ( ${withdrawalWriteBoundary(connection, "open")} OR ${restoration} )
      AND EXISTS(SELECT 1 FROM deleted_accounts d WHERE d.id=h.account_id AND d.requested_at_ms=h.requested_at_ms)
      AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?4 AND livemode=?5)
    RETURNING CASE WHEN ${restoration} THEN 'restore' ELSE 'open' END AS purpose`)
    .bind(input.accountId, input.requestedAtMs, input.generation, ...stripeScope(connection))
    .first<"open" | "restore">("purpose");
}
