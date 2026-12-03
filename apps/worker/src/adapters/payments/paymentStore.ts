import {
  hourMs,
  type MatchState,
  type PaymentStore,
  type StripeSubscription,
  type PaymentReconciliationErrorKind,
  type SubscriptionLease,
  type SubscriptionProgress,
  type SubscriptionSnapshot,
  type WebhookReceipt,
} from "@tetraboard/context-payments";
import { D1PaymentAccounts } from "./paymentAccounts";
import { pendingPaymentSql } from "./paymentRecoveryStore";
import { restrictPaymentMembership } from "./paymentMembershipRestriction";

const openSubscription = "ended_at_ms IS NULL AND status NOT IN ('canceled', 'incomplete_expired')";

export class D1PaymentStore implements PaymentStore {
  private readonly accounts: D1PaymentAccounts;

  constructor(
    private readonly db: D1Database,
    secret: string,
  ) {
    this.accounts = new D1PaymentAccounts(db, secret);
  }

  async recordWebhook({ eventId, eventType, subscriptionId, receivedAtMs }: WebhookReceipt) {
    const receipt = this.db
      .prepare(`INSERT OR IGNORE INTO payment_webhook_events
        (event_id,event_type,subscription_id,received_at_ms,processed_at_ms)
        VALUES (?,?,?,?,?)`)
      .bind(eventId, eventType, subscriptionId, receivedAtMs, subscriptionId ? null : receivedAtMs);
    const statements = [receipt];
    // changes() は同じ batch 内の受付 INSERT の結果です。
    if (subscriptionId)
      statements.push(
        this.db
          .prepare(`INSERT INTO payment_subscriptions (subscription_id,requested_gen,updated_at_ms)
          SELECT ?,1,? WHERE changes()=1
          ON CONFLICT(subscription_id) DO UPDATE SET
            requested_gen=requested_gen+1, updated_at_ms=excluded.updated_at_ms`)
          .bind(subscriptionId, receivedAtMs),
      );
    if (subscriptionId && eventType === "invoice.paid")
      statements.push(
        this.db
          .prepare(`UPDATE payment_cancellation_requests SET renewal_gen=renewal_gen+1,
        renewal_checked_at_ms=NULL,renewal_scan_after=NULL,next_attempt_at_ms=0
        WHERE subscription_id=? AND first_reflected_at_ms IS NOT NULL AND changes()=1`)
          .bind(subscriptionId),
      );
    const [inserted] = await this.db.batch(statements);
    return inserted.meta.changes === 1;
  }

  async requestReconciliation(id: string, nowMs: number, source?: "stripe" | "known") {
    // Stripe 一覧で再発見したときは、照合待ちでも以前の消失判定の世代を進めます。
    const nextGeneration = `CASE WHEN ?3='stripe' AND missing_confirmed_gen IS NOT NULL
      THEN requested_gen+1 ELSE MAX(requested_gen,reconciled_gen+1) END`;
    const result = await this.db
      .prepare(`INSERT INTO payment_subscriptions (subscription_id,requested_gen,updated_at_ms) VALUES (?1,1,?2)
        ON CONFLICT(subscription_id) DO UPDATE SET
          requested_gen=${nextGeneration},
          updated_at_ms=CASE WHEN requested_gen<${nextGeneration} THEN excluded.updated_at_ms ELSE updated_at_ms END
        WHERE ?3 IS NOT 'known' OR match_state IS NOT 'missing' OR requested_gen>reconciled_gen`)
      .bind(id, nowMs, source ?? null)
      .run();
    return result.meta.changes === 1;
  }

  async claimSubscription(id: string, nowMs: number): Promise<SubscriptionLease | null> {
    const row = await this.db
      .prepare(`UPDATE payment_subscriptions SET lease_token=?, lease_expires_at_ms=?
        WHERE subscription_id=? AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms<?)
        RETURNING lease_token AS token, requested_gen AS generation, attempts,
          reconciliation_progress AS progressJson`)
      .bind(crypto.randomUUID(), nowMs + 60_000, id, nowMs)
      .first<Omit<SubscriptionLease, "progress"> & { progressJson: string | null }>();
    if (!row) return null;
    const { progressJson, ...lease } = row;
    return { ...lease, progress: progressJson === null ? null : JSON.parse(progressJson) };
  }

  findPaymentAccount(correlator: string) {
    return this.accounts.find(correlator);
  }

  scanPaymentAccounts(correlator: string, after: string | null, limit: number) {
    return this.accounts.scan(correlator, after, limit);
  }

  restrictSubscription(
    id: string,
    lease: SubscriptionLease,
    subscription: StripeSubscription,
    nowMs: number,
  ) {
    return restrictPaymentMembership(this.db, id, lease, subscription, nowMs);
  }

  async releaseSupersededSubscription(id: string, lease: SubscriptionLease, nowMs: number) {
    const result = await this.db
      .prepare(`UPDATE payment_subscriptions SET reconciliation_progress=NULL,
        lease_token=NULL, lease_expires_at_ms=NULL, next_attempt_at_ms=?1, updated_at_ms=?1
        WHERE subscription_id=?2 AND lease_token=?3 AND lease_expires_at_ms>=?1 AND requested_gen<>?4`)
      .bind(nowMs, id, lease.token, lease.generation)
      .run();
    return result.meta.changes === 1;
  }

  async saveSubscription(
    id: string,
    lease: SubscriptionLease,
    snapshot: SubscriptionSnapshot,
    nowMs: number,
  ) {
    const statements = [this.updateSubscription(id, lease, snapshot, nowMs)];
    // 占有を失って UPDATE できなかった取得結果は、対応表にも書き込みません。
    if (snapshot.accountId && snapshot.correlator)
      statements.push(this.saveAccountMapping(snapshot, nowMs));
    statements.push(
      this.db
        .prepare(`UPDATE payment_webhook_events SET processed_at_ms=?1
        WHERE subscription_id=?2 AND processed_at_ms IS NULL
          AND (checkout_session_id IS NULL OR EXISTS(SELECT 1 FROM payment_checkout_sessions cs
            WHERE cs.session_id=checkout_session_id AND cs.checked_at_ms IS NOT NULL
              AND cs.requested_gen=cs.reconciled_gen))
          AND EXISTS(SELECT 1 FROM payment_subscriptions
            WHERE subscription_id=?2 AND requested_gen=reconciled_gen AND reconciled_gen=?3
              AND reconciled_at_ms=?1)`)
        .bind(nowMs, id, lease.generation),
    );

    const [updated] = await this.db.batch<{
      match_state: MatchState;
      account_id: string | null;
      pending: number;
      is_open: number;
      open_count: number;
    }>(statements);
    const row = updated.results[0];
    return row
      ? {
          pending: Boolean(row.pending),
          matchState: row.match_state,
          accountId: row.account_id,
          open: Boolean(row.is_open),
          openMatchedCount: row.open_count,
        }
      : null;
  }

  private updateSubscription(
    id: string,
    lease: SubscriptionLease,
    s: SubscriptionSnapshot,
    nowMs: number,
  ) {
    const deleted = "EXISTS(SELECT 1 FROM deleted_accounts WHERE id=?1)";
    return this.db
      .prepare(`UPDATE payment_subscriptions SET
      account_id=?1, stripe_customer_id=?2,
      match_state=CASE WHEN ${deleted} THEN 'deleted_account' ELSE ?3 END,
      status=?4, cancel_at_period_end=?5, current_period_end_ms=?6, ended_at_ms=?7,
      paid_through_ms=?8, first_paid_at_ms=?9,
      member_until_ms=CASE WHEN ${deleted} THEN NULL ELSE ?10 END,
      reconciled_gen=?11, reconciled_at_ms=?12, updated_at_ms=?12, reconciliation_progress=NULL,
      last_error=NULL, missing_confirmed_at_ms=NULL, missing_confirmed_gen=NULL, missing_confirmed_account_id=NULL,
      lease_token=NULL, lease_expires_at_ms=NULL, attempts=0, next_attempt_at_ms=NULL
      WHERE subscription_id=?13 AND lease_token=?14 AND lease_expires_at_ms>=?12 AND requested_gen=?11
      RETURNING match_state, account_id, requested_gen>reconciled_gen AS pending,
        CASE WHEN ${openSubscription} THEN 1 ELSE 0 END AS is_open,
        CASE WHEN match_state='matched' AND ${openSubscription} THEN 1 + (
          SELECT COUNT(*) FROM payment_subscriptions other
            WHERE other.account_id=?1 AND other.subscription_id<>?13
              AND other.match_state='matched' AND ${openSubscription}
        ) ELSE 0 END AS open_count`)
      .bind(
        s.accountId,
        s.stripeCustomerId,
        s.matchState,
        s.status,
        Number(s.cancelAtPeriodEnd),
        s.currentPeriodEndMs,
        s.endedAtMs,
        s.paidThroughMs,
        s.firstPaidAtMs,
        s.memberUntilMs,
        lease.generation,
        nowMs,
        id,
        lease.token,
      );
  }

  private saveAccountMapping(s: SubscriptionSnapshot, nowMs: number) {
    return this.db
      .prepare(`INSERT INTO payment_accounts (account_id,correlator,stripe_customer_id,created_at_ms)
      SELECT ?1,?2,CASE WHEN NOT EXISTS(
        SELECT 1 FROM payment_accounts WHERE stripe_customer_id=?3 AND account_id<>?1
      ) THEN ?3 END,?4
      WHERE changes()=1
      ON CONFLICT(account_id) DO UPDATE SET stripe_customer_id=excluded.stripe_customer_id
      WHERE payment_accounts.stripe_customer_id IS NULL`)
      .bind(s.accountId, s.correlator, s.stripeCustomerId, nowMs);
  }

  async checkpointSubscription(
    id: string,
    lease: SubscriptionLease,
    progress: SubscriptionProgress,
    nowMs: number,
    nextAttemptAtMs: number,
  ) {
    const result = await this.db
      .prepare(`UPDATE payment_subscriptions SET reconciliation_progress=?1,
        lease_token=NULL, lease_expires_at_ms=NULL, next_attempt_at_ms=?2, updated_at_ms=?3
        WHERE subscription_id=?4 AND lease_token=?5 AND lease_expires_at_ms>=?3 AND requested_gen=?6`)
      .bind(JSON.stringify(progress), nextAttemptAtMs, nowMs, id, lease.token, lease.generation)
      .run();
    return result.meta.changes === 1;
  }

  async failSubscription(
    id: string,
    lease: SubscriptionLease,
    reason: PaymentReconciliationErrorKind,
    nowMs: number,
    nextAttemptAtMs: number,
  ) {
    const result = await this.db
      .prepare(`UPDATE payment_subscriptions SET lease_token=NULL, lease_expires_at_ms=NULL,
      attempts=attempts+1, next_attempt_at_ms=?1, updated_at_ms=?2, last_error=?5
      WHERE subscription_id=?3 AND lease_token=?4 AND lease_expires_at_ms>=?2 AND requested_gen=?6`)
      .bind(nextAttemptAtMs, nowMs, id, lease.token, reason, lease.generation)
      .run();
    return result.meta.changes === 1;
  }

  async *listKnownSubscriptionIds(after: string | null): AsyncIterable<string> {
    const pageSize = 100;
    for (;;) {
      const { results } = await this.db
        .prepare(
          "SELECT subscription_id FROM payment_subscriptions WHERE subscription_id>? ORDER BY subscription_id LIMIT ?",
        )
        .bind(after ?? "", pageSize)
        .all<{ subscription_id: string }>();
      for (const { subscription_id } of results) yield subscription_id;
      if (results.length < pageSize) return;
      after = results[pageSize - 1].subscription_id;
    }
  }

  async listDueSubscriptions(nowMs: number, limit: number) {
    const { results } = await this.db
      .prepare(`SELECT subscription_id FROM payment_subscriptions
      WHERE (next_attempt_at_ms IS NULL OR next_attempt_at_ms<=?1)
        AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms<?1)
        AND (
          requested_gen>reconciled_gen
          OR (member_until_ms BETWEEN ?2 AND ?1 AND reconciled_at_ms<=member_until_ms)
          OR (match_state IS NOT 'missing' AND ${openSubscription} AND reconciled_at_ms<=?3)
        )
      ORDER BY (requested_gen>reconciled_gen) DESC, updated_at_ms ASC, subscription_id ASC LIMIT ?4`)
      .bind(nowMs, nowMs - 48 * hourMs, nowMs - 24 * hourMs, limit)
      .all<{ subscription_id: string }>();
    return results.map((row) => row.subscription_id);
  }

  async purgeWebhookEvents(beforeMs: number) {
    const result = await this.db
      .prepare("DELETE FROM payment_webhook_events WHERE received_at_ms<?")
      .bind(beforeMs)
      .run();
    return result.meta.changes;
  }
}

export function readPaymentSummary(db: D1Database) {
  return db
    .prepare(`SELECT
    COUNT(*) FILTER (WHERE ${pendingPaymentSql}) AS pending,
    COUNT(*) FILTER (WHERE match_state='missing') AS missing,
    COUNT(*) FILTER (WHERE match_state='unmatched') AS unmatched,
    COUNT(*) FILTER (WHERE match_state='unmatched' AND ${openSubscription}) AS unmatchedOpen,
    COUNT(*) FILTER (WHERE match_state='wrong_price') AS wrongPrice,
    COUNT(*) FILTER (WHERE match_state='wrong_price' AND ${openSubscription}) AS wrongPriceOpen
    FROM payment_subscriptions`)
    .first<{
      pending: number;
      missing: number;
      unmatched: number;
      unmatchedOpen: number;
      wrongPrice: number;
      wrongPriceOpen: number;
    }>();
}
