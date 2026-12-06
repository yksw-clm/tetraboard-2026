import {
  confirmBadgeHistory,
  type BadgeHistory,
  type BadgePaymentPeriod,
  type SubscriptionLease,
  type SubscriptionSnapshot,
} from "@tetraboard/context-payments";
import { accountNotDeletedSql } from "../../db/deletionGuard";
import {
  contract,
  environment,
  leased,
  leaseKey,
  openBoundary,
  registered,
  type StripeScope,
} from "./paymentBadgeEvidence";

type StoredHistory = {
  accountId: string | null;
  customerId: string | null;
  priceId: string | null;
  intervalId: string | null;
  startMs: number | null;
  untilMs: number | null;
  deniedAtMs: number | null;
  graceJson: string;
  databaseId: string | null;
  openedAtMs: number | null;
  installedAtMs: number;
  observedUnpaidAtMs: number | null;
};

export async function badgeSnapshotStatements(
  scope: StripeScope,
  id: string,
  lease: SubscriptionLease,
  snapshot: SubscriptionSnapshot,
  now: number,
) {
  const scan = snapshot.badgeScan;
  if (!scan) return [];
  const { db } = scope;
  const key = leaseKey(scope, id, lease, now);
  const cleanup = db
    .prepare(`DELETE FROM payment_badge_periods WHERE ${contract} AND generation<=?4
    AND EXISTS(SELECT 1 FROM payment_subscriptions s WHERE s.subscription_id=?3 AND ${leased})`)
    .bind(...key);
  if (
    !snapshot.accountId ||
    !snapshot.supporterPriceId ||
    snapshot.matchState !== "matched" ||
    scan.invalid ||
    (snapshot.paidThroughMs !== null &&
      (snapshot.memberUntilMs === null || snapshot.memberUntilMs <= now))
  )
    return [cleanup];

  const { state, periods } = await readBadgeProof(db, key, scan.scanIds, snapshot.correlator);
  if (!state?.databaseId || state.openedAtMs === null) return [cleanup];
  const history = verifiedHistory(snapshot, state, periods, now);
  if (!history) return [cleanup];
  const interval =
    history.startMs === null
      ? null
      : state.deniedAtMs === null && history.startMs === state.startMs
        ? state.intervalId
        : crypto.randomUUID();
  return [
    saveBadgeHistory(
      db,
      key,
      snapshot,
      state,
      history,
      interval,
      snapshot.accountId,
      snapshot.supporterPriceId,
    ),
    expireBadgePermission(scope, snapshot.accountId, interval, now),
    cleanup,
  ];
}

function expireBadgePermission(
  scope: StripeScope,
  accountId: string,
  interval: string | null,
  now: number,
) {
  return scope.db
    .prepare(`UPDATE supporter_badge_visibility AS v
    SET interval_id=NULL,consent_version=NULL,selected_at_ms=NULL,revision=?6
    WHERE changes()=1 AND ${environment} AND account_id=?3
      AND ?4 IS NOT NULL AND v.interval_id<>?4
      AND NOT EXISTS(SELECT 1 FROM payment_badge_history h JOIN payment_subscriptions s
        ON s.subscription_id=h.subscription_id WHERE h.stripe_account_id=?1 AND h.livemode=?2
          AND h.account_id=?3 AND h.interval_id=v.interval_id
          AND h.denied_at_ms IS NULL AND h.until_ms>?5 AND s.member_until_ms>?5)`)
    .bind(scope.accountId, Number(scope.livemode), accountId, interval, now, crypto.randomUUID());
}

async function readBadgeProof(
  db: D1Database,
  key: ReturnType<typeof leaseKey>,
  scanIds: string[],
  correlator: string | null,
) {
  const [stateRows, periodRows] = await db.batch<StoredHistory & BadgePaymentPeriod>([
    db
      .prepare(`SELECT h.account_id AS accountId,h.stripe_customer_id AS customerId,h.price_id AS priceId,
      h.interval_id AS intervalId,h.start_ms AS startMs,h.until_ms AS untilMs,h.denied_at_ms AS deniedAtMs,
      h.grace_json AS graceJson,b.database_id AS databaseId,b.opened_at_ms AS openedAtMs,
      MAX(r.installed_at_ms,b.opened_at_ms) AS installedAtMs,
      CASE WHEN s.reconciled_gen=h.generation AND s.paid_through_ms IS NULL AND h.until_ms IS NULL
        THEN s.reconciled_at_ms END AS observedUnpaidAtMs
      FROM payment_badge_rollout r JOIN oauth_write_boundary b ON ${openBoundary}
      JOIN payment_subscriptions s ON s.subscription_id=?3
      LEFT JOIN payment_badge_history h ON h.stripe_account_id=?1 AND h.livemode=?2
        AND h.subscription_id=?3 AND h.database_id=b.database_id AND h.database_opened_at_ms=b.opened_at_ms
      WHERE r.id=1`)
      .bind(...key.slice(0, 3)),
    db
      .prepare(`SELECT start_ms AS startMs,end_ms AS endMs,MAX(initial) AS initial FROM payment_badge_periods
      WHERE ${contract} AND generation=?4 AND scan_id IN (SELECT value FROM json_each(?5)) AND correlator=?6
      GROUP BY start_ms,end_ms`)
      .bind(...key.slice(0, 4), JSON.stringify(scanIds), correlator),
  ]);
  return { state: stateRows.results[0], periods: periodRows.results };
}

function verifiedHistory(
  snapshot: SubscriptionSnapshot,
  state: StoredHistory,
  periods: BadgePaymentPeriod[],
  now: number,
) {
  const sameOwner =
    state.accountId === snapshot.accountId && state.customerId === snapshot.stripeCustomerId;
  if (state.accountId && !sameOwner) return null;
  const previous: BadgeHistory | null = sameOwner
    ? {
        startMs: state.startMs,
        untilMs: state.untilMs,
        deniedAtMs: state.deniedAtMs,
        grace: JSON.parse(state.graceJson),
      }
    : null;
  // A price change requires a confirmed stop, followed by covered payment at the new price.
  if (previous && state.priceId !== snapshot.supporterPriceId && previous.deniedAtMs === null)
    return null;
  const history =
    snapshot.paidThroughMs === null
      ? (previous ?? { startMs: null, untilMs: null, deniedAtMs: null, grace: [] })
      : snapshot.memberUntilMs === null
        ? null
        : confirmBadgeHistory({
            periods: periods,
            previous,
            paidThroughMs: snapshot.paidThroughMs,
            memberUntilMs: snapshot.memberUntilMs,
            createdAtMs: snapshot.badgeScan?.createdAtMs ?? null,
            observedUnpaidAtMs: state.observedUnpaidAtMs,
            installedAtMs: state.installedAtMs,
            nowMs: now,
          });
  if (
    !history ||
    (history.startMs === null && previous?.startMs != null) ||
    (snapshot.paidThroughMs === null && previous && previous.untilMs !== null)
  )
    return null;
  return history;
}

function saveBadgeHistory(
  db: D1Database,
  key: ReturnType<typeof leaseKey>,
  snapshot: SubscriptionSnapshot,
  state: StoredHistory,
  history: BadgeHistory,
  interval: string | null,
  accountId: string,
  priceId: string,
) {
  return db
    .prepare(`INSERT INTO payment_badge_history
      (stripe_account_id,livemode,subscription_id,generation,account_id,stripe_customer_id,price_id,
        database_id,database_opened_at_ms,interval_id,start_ms,until_ms,denied_at_ms,grace_json)
      SELECT ?1,?2,?3,?4,?7,?8,?9,?10,?11,?12,?13,?14,?17,?15
      WHERE ${registered} AND ${accountNotDeletedSql("?7")}
        AND EXISTS(SELECT 1 FROM payment_subscriptions s WHERE s.subscription_id=?3 AND ${leased})
        AND EXISTS(SELECT 1 FROM oauth_write_boundary b WHERE ${openBoundary}
          AND b.database_id=?10 AND b.opened_at_ms=?11)
        AND NOT EXISTS(SELECT 1 FROM payment_accounts
          WHERE (stripe_customer_id=?8 AND account_id<>?7)
             OR (account_id=?7 AND (correlator IS NOT ?16 OR stripe_customer_id IS NOT NULL AND stripe_customer_id<>?8)))
      ON CONFLICT DO UPDATE SET generation=excluded.generation, account_id=excluded.account_id,
        stripe_customer_id=excluded.stripe_customer_id,price_id=excluded.price_id,
        database_id=excluded.database_id,database_opened_at_ms=excluded.database_opened_at_ms,
        interval_id=excluded.interval_id,start_ms=excluded.start_ms,until_ms=excluded.until_ms,
        denied_at_ms=excluded.denied_at_ms,grace_json=excluded.grace_json`)
    .bind(
      ...key,
      accountId,
      snapshot.stripeCustomerId,
      priceId,
      state.databaseId,
      state.openedAtMs,
      interval,
      history.startMs,
      history.untilMs,
      JSON.stringify(history.grace),
      snapshot.correlator,
      history.deniedAtMs,
    );
}
