import { hourMs, type ReconciliationCursor } from "@tetraboard/context-payments";

const runName = "daily";
type ReconciliationRun = ReconciliationCursor & { startedAtMs: number };

export async function readScheduledReconciliationRun(
  db: D1Database,
  scheduledAtMs: number,
  nowMs: number,
) {
  if (new Date(scheduledAtMs).getUTCHours() === 18) {
    // 同じ3時台の再実行で、完了済みの照合を最初から始めないようにします。
    const startOfHour = Math.floor(scheduledAtMs / hourMs) * hourMs;
    await db
      .prepare(`INSERT INTO payment_reconciliation_runs (name, started_at_ms, updated_at_ms)
        VALUES (?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET phase='stripe', cursor=NULL, started_at_ms=excluded.started_at_ms,
          updated_at_ms=excluded.updated_at_ms, completed_at_ms=NULL
        WHERE completed_at_ms IS NOT NULL AND started_at_ms<excluded.started_at_ms`)
      .bind(runName, startOfHour, nowMs)
      .run();
  }
  return db
    .prepare(`SELECT phase, cursor AS after, started_at_ms AS startedAtMs FROM payment_reconciliation_runs
      WHERE name=? AND completed_at_ms IS NULL`)
    .bind(runName)
    .first<ReconciliationRun>();
}

export async function advanceScheduledReconciliationRun(
  db: D1Database,
  run: ReconciliationRun,
  nextCursor: ReconciliationCursor | null,
  nowMs: number,
) {
  await db
    .prepare(`UPDATE payment_reconciliation_runs SET phase=?, cursor=?, updated_at_ms=?, completed_at_ms=?
      WHERE name=? AND started_at_ms=? AND completed_at_ms IS NULL AND phase=? AND cursor IS ?`)
    .bind(
      nextCursor?.phase ?? run.phase,
      nextCursor?.after ?? null,
      nowMs,
      nextCursor === null ? nowMs : null,
      runName,
      run.startedAtMs,
      run.phase,
      run.after,
    )
    .run();
}
