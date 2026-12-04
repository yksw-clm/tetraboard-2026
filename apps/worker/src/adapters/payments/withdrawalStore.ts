import { databaseIdPattern } from "../account/oauthWriteBoundary";
import {
  databaseNow,
  paymentWritesOpen,
  stripeScope,
  type SupporterConnection,
} from "./supporterAccess";

export type WithdrawalKind =
  | "session_scan"
  | "session"
  | "customer"
  | "contract"
  | "invoice"
  | "payment";

export type WithdrawalWork = {
  kind: WithdrawalKind;
  target_id: string;
  parent_id: string | null;
  pending: number;
  cursor: string | null;
  evidence: string | null;
  issue: string | null;
};

export type WithdrawalOutcome = {
  issue?: string;
  cursor?: string | null;
  evidence?: object;
  discovered?: D1PreparedStatement[];
};

export type WithdrawalLease = {
  accountId: string;
  requestedAtMs: number;
  generation: number;
  token: string;
};

export function restorationWriteBoundary(connection: SupporterConnection) {
  const id = connection.env.OAUTH_WRITE_DB_ID;
  if (!id || !databaseIdPattern.test(id)) return "0";
  return `EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='restoring'
    AND database_id='${id}' AND sealed_at_ms IS NULL)`;
}

export function withdrawalWriteBoundary(
  connection: SupporterConnection,
  purpose: "open" | "restore",
) {
  return purpose === "restore"
    ? restorationWriteBoundary(connection)
    : paymentWritesOpen(connection.env);
}

export async function claimWithdrawal(
  connection: SupporterConnection,
  accountId: string,
  boundary: string,
) {
  return connection.db
    .prepare(`UPDATE payment_deletion_handoff AS h SET lease_token=?2,lease_until_ms=${databaseNow}+60000
    WHERE h.account_id=?1 AND h.lease_until_ms<=${databaseNow} AND ${boundary}
      AND EXISTS(SELECT 1 FROM deleted_accounts d WHERE d.id=h.account_id AND d.requested_at_ms=h.requested_at_ms)
    RETURNING account_id AS accountId,requested_at_ms AS requestedAtMs,requested_gen AS generation,lease_token AS token`)
    .bind(accountId, crypto.randomUUID())
    .first<WithdrawalLease>();
}

const auditIntervalMs = 12 * 60 * 60_000;
const retryIntervalMs = 5 * 60_000;

export class WithdrawalStore {
  readonly params;
  readonly gate;

  constructor(
    readonly connection: SupporterConnection,
    readonly lease: WithdrawalLease,
    boundary: string,
  ) {
    this.params = [
      lease.accountId,
      lease.requestedAtMs,
      ...stripeScope(connection),
      lease.generation,
      lease.token,
    ] as const;
    this.gate = `EXISTS(SELECT 1 FROM payment_deletion_handoff h JOIN deleted_accounts d
       ON d.id=h.account_id AND d.requested_at_ms=h.requested_at_ms
       WHERE h.account_id=?1 AND h.requested_at_ms=?2 AND h.requested_gen=?5
       AND h.lease_token=?6 AND h.lease_until_ms>${databaseNow})
      AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?3 AND livemode=?4)
      AND ${boundary}`;
  }

  prepare(query: string, ...values: (string | number | null)[]) {
    return this.connection.db.prepare(query).bind(...this.params, ...values);
  }

  scope(alias = "") {
    return `${alias}account_id=?1 AND ${alias}requested_at_ms=?2 AND ${alias}stripe_account_id=?3 AND ${alias}livemode=?4`;
  }

  private seedFrom(kind: WithdrawalKind, source: string, ...values: (string | number | null)[]) {
    return this.prepare(
      `INSERT INTO payment_withdrawal_work
      (account_id,requested_at_ms,stripe_account_id,livemode,kind,target_id,parent_id,scheduled_gen)
      SELECT ?1,?2,?3,?4,'${kind}',source.target,source.parent,?5 FROM (${source}) source
      WHERE source.target IS NOT NULL AND ${this.gate} ON CONFLICT DO NOTHING`,
      ...values,
    );
  }

  discover(kind: WithdrawalKind, id: string, parent: string | null = null) {
    return this.seedFrom(kind, "SELECT ?7 AS target,?8 AS parent", id, parent);
  }

  discoverMany(kind: WithdrawalKind, ids: string[], parent: string | null = null) {
    return ids.length
      ? [
          this.seedFrom(
            kind,
            "SELECT value AS target,?8 AS parent FROM json_each(?7)",
            JSON.stringify(ids),
            parent,
          ),
        ]
      : [];
  }

  private reopenIfPending() {
    return this.prepare(`UPDATE payment_deletion_handoff SET requested_gen=requested_gen+1,
      next_attempt_at_ms=0,updated_at_ms=${databaseNow}
      WHERE account_id=?1 AND requested_at_ms=?2 AND requested_gen=completed_gen
        AND EXISTS(SELECT 1 FROM payment_withdrawal_work WHERE ${this.scope()} AND pending=1)
        AND ${this.gate}`);
  }

  async seed(correlator: string) {
    const { db, env } = this.connection;
    await db.batch([
      this.seedFrom(
        "session_scan",
        `SELECT 'all' AS target,NULL AS parent WHERE EXISTS(
        SELECT 1 FROM payment_checkout_attempts a WHERE a.account_id=?1
          AND a.stripe_account_id=?3 AND a.livemode=?4 AND a.origin=?7 AND a.first_sent_at_ms IS NOT NULL
          AND (a.scan_until IS NOT NULL OR NOT EXISTS(SELECT 1 FROM payment_checkout_sessions s WHERE s.attempt_id=a.id
            AND s.stripe_account_id=?3 AND s.livemode=?4 AND s.account_id=a.account_id
            AND s.correlator=a.correlator AND s.price_id=a.price_id AND s.verified=1))
      )`,
        env.APP_ORIGIN,
      ),
      this.seedFrom(
        "customer",
        `SELECT stripe_customer_id AS target,NULL AS parent FROM payment_accounts
        WHERE account_id=?1 AND correlator=?7
        UNION SELECT stripe_customer_id,NULL FROM payment_subscriptions
          WHERE account_id=?1 AND match_state IN ('matched','deleted_account')`,
        correlator,
      ),
      this.seedFrom(
        "session",
        `SELECT s.session_id AS target,NULL AS parent FROM payment_checkout_sessions s
        LEFT JOIN payment_checkout_attempts a ON a.id=s.attempt_id
        WHERE s.stripe_account_id=?3 AND s.livemode=?4
          AND (s.account_id=?1 OR s.correlator=?7 OR (a.account_id=?1 AND a.stripe_account_id=?3
          AND a.livemode=?4 AND a.origin=?8))`,
        correlator,
        env.APP_ORIGIN,
      ),
      this.seedFrom(
        "contract",
        `SELECT subscription_id AS target,NULL AS parent FROM payment_subscriptions
        WHERE account_id=?1
        UNION SELECT subscription_id,NULL FROM payment_cancellation_requests
        WHERE account_id=?1 AND stripe_account_id=?3 AND livemode=?4 AND origin=?7`,
        env.APP_ORIGIN,
      ),
      this.seedFrom(
        "invoice",
        `SELECT invoice_id AS target,subscription_id AS parent FROM payment_withdrawal_invoices
        WHERE account_id=?1 AND withdrawal_requested_at_ms=?2 AND stripe_account_id=?3 AND livemode=?4`,
      ),
      this
        .prepare(`UPDATE payment_withdrawal_work SET pending=1,next_attempt_at_ms=0,scheduled_gen=?5,
        cursor=CASE WHEN kind='session_scan' THEN cursor END
        WHERE ${this.scope()} AND scheduled_gen<>?5 AND ${this.gate}`),
      this.reopenIfPending(),
    ]);
  }

  next() {
    return this.prepare(`SELECT kind,target_id,parent_id,pending,cursor,evidence,issue FROM payment_withdrawal_work
      WHERE ${this.scope()} AND next_attempt_at_ms<=${databaseNow} AND ${this.gate}
      ORDER BY CASE WHEN kind IN ('session','contract') AND cursor IS NULL THEN 0 ELSE 1 END,
        next_attempt_at_ms, CASE kind WHEN 'invoice' THEN 0 WHEN 'customer' THEN 1 ELSE 2 END, target_id LIMIT 1`).first<WithdrawalWork>();
  }

  async record(work: WithdrawalWork, result: WithdrawalOutcome) {
    const delay = result.cursor ? 0 : result.issue ? retryIntervalMs : auditIntervalMs;
    await this.connection.db.batch([
      ...(result.discovered ?? []),
      this.prepare(
        `UPDATE payment_withdrawal_work SET
        pending=CASE WHEN ?9 IS NOT NULL THEN 1 WHEN ?10 IS NOT NULL THEN pending ELSE 0 END,
        issue=?9,cursor=?10,evidence=COALESCE(?11,evidence),next_attempt_at_ms=${databaseNow}+?12
        WHERE ${this.scope()} AND kind=?7 AND target_id=?8 AND ${this.gate}`,
        work.kind,
        work.target_id,
        result.issue ?? null,
        result.cursor ?? null,
        result.evidence ? JSON.stringify(result.evidence) : null,
        delay,
      ),
      this.reopenIfPending(),
    ]);
  }

  async defer(work: WithdrawalWork) {
    await this.prepare(
      `UPDATE payment_withdrawal_work SET next_attempt_at_ms=${databaseNow}+?9
      WHERE ${this.scope()} AND kind=?7 AND target_id=?8 AND ${this.gate}`,
      work.kind,
      work.target_id,
      retryIntervalMs,
    ).run();
  }

  current() {
    return this.prepare(`SELECT ?1 AS account WHERE ${this.gate}`).first();
  }

  async holdOwnership() {
    const { db } = this.connection;
    await db.batch([
      this.discover("session_scan", "all"),
      this.prepare(`UPDATE payment_withdrawal_work SET issue='account_ownership',pending=1,
        next_attempt_at_ms=${databaseNow}+${retryIntervalMs}
        WHERE ${this.scope()} AND kind='session_scan' AND ${this.gate}`),
      this.reopenIfPending(),
    ]);
  }

  async release(blocked = false) {
    const { db } = this.connection;
    await db
      .prepare(`UPDATE payment_deletion_handoff SET lease_token=NULL,lease_until_ms=0,
      next_attempt_at_ms=CASE WHEN ?4=1 THEN ${databaseNow}+${retryIntervalMs}
      WHEN requested_gen<>?3 THEN 0 ELSE COALESCE((
        SELECT MIN(next_attempt_at_ms) FROM payment_withdrawal_work w WHERE w.account_id=?1
          AND w.requested_at_ms=payment_deletion_handoff.requested_at_ms
          AND w.stripe_account_id=?5 AND w.livemode=?6
      ), ${databaseNow}+300000) END
      WHERE account_id=?1 AND lease_token=?2
        AND NOT EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')`)
      .bind(
        this.lease.accountId,
        this.lease.token,
        this.lease.generation,
        Number(blocked),
        ...stripeScope(this.connection),
      )
      .run();
  }
}
