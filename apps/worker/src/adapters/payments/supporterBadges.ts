import { supporterBadgeMonths } from "@tetraboard/context-payments";
import {
  supporterBadgeConsentVersion,
  type SupporterBadgeVisibility,
  type SupporterBadgeVisibilityInput,
} from "@tetraboard/protocol";
import { deletionGuard, type DeletionScope } from "../../db/deletionGuard";
import { createPaymentCorrelator } from "./correlator";
import { configuredMembershipMode } from "./paymentMemberships";
import { purchaseReviewPending } from "./purchaseReview";
import {
  paymentWritesOpen,
  registeredSupporterSql,
  supporterSessionSql,
  type SupporterIdentity,
} from "./supporterAccess";

// A badge must never choose between multiple open contracts or ambiguous payment owners.
function badgeSql(
  env: Env,
  account: string,
  mode: string,
  now: string,
  configured: string,
  price: string,
) {
  return `SELECT h.interval_id,h.start_ms,MIN(h.until_ms,s.member_until_ms) AS until_ms
    FROM payment_badge_history h JOIN payment_subscriptions s ON s.subscription_id=h.subscription_id
    JOIN payment_stripe_accounts p ON p.id=1 AND p.account_id=h.stripe_account_id AND p.livemode=h.livemode
    JOIN payment_accounts a ON a.account_id=h.account_id AND a.stripe_customer_id=h.stripe_customer_id
    JOIN oauth_write_boundary b ON b.id=1 AND b.database_id=h.database_id AND b.opened_at_ms=h.database_opened_at_ms
    WHERE ${configured} AND ${paymentWritesOpen(env)} AND h.account_id=${account} AND h.livemode=${mode}
      AND s.account_id=h.account_id AND s.stripe_customer_id=h.stripe_customer_id AND s.reconciled_price_id=h.price_id
      AND s.match_state='matched' AND s.checkout_consent NOT IN ('pending','unverified')
      AND (h.price_id=${price} OR (s.checkout_consent='accepted' AND EXISTS(
        SELECT 1 FROM payment_checkout_sessions cs WHERE cs.subscription_id=h.subscription_id
          AND cs.stripe_account_id=h.stripe_account_id AND cs.livemode=h.livemode AND cs.account_id=h.account_id
          AND cs.customer_id=h.stripe_customer_id AND cs.price_id=h.price_id
          AND cs.verified=1 AND cs.terms_consent='accepted' AND cs.requested_gen=cs.reconciled_gen)))
      AND s.requested_gen=h.generation AND s.reconciled_gen=h.generation AND s.member_until_ms>${now}
      AND h.denied_at_ms IS NULL AND h.interval_id IS NOT NULL AND h.start_ms<=${now} AND h.until_ms>${now}
      AND NOT EXISTS(SELECT 1 FROM payment_subscriptions o WHERE o.account_id=h.account_id
        AND o.subscription_id<>s.subscription_id AND o.match_state='matched'
        AND (o.member_until_ms>${now} OR (o.ended_at_ms IS NULL AND o.status NOT IN ('canceled','incomplete_expired')
          AND (o.cancel_at_period_end=0 OR o.paid_through_ms>${now} OR o.requested_gen>o.reconciled_gen))))
      AND NOT ${purchaseReviewPending(account)}`;
}

export async function readSupporterBadgeMonths(env: Env, accountId: string, profileId?: string) {
  const mode = configuredMembershipMode(env);
  if (mode === undefined) return null;
  const now = Date.now();
  const visibility =
    profileId === undefined
      ? ""
      : `AND EXISTS(
    SELECT 1 FROM user u WHERE u.id=?1 AND u.publicProfileId=?5)
    AND EXISTS(SELECT 1 FROM supporter_badge_visibility v
      JOIN payment_stripe_accounts p ON p.id=1 AND v.stripe_account_id=p.account_id AND v.livemode=p.livemode
      JOIN oauth_write_boundary b ON b.id=1 AND v.database_id=b.database_id AND v.database_opened_at_ms=b.opened_at_ms
      WHERE v.account_id=?1 AND v.interval_id=badge.interval_id AND v.consent_version=?6)`;
  const row = await env.APP_DB.prepare(`SELECT badge.start_ms FROM
    (${badgeSql(env, "?1", "?2", "?3", "1", "?4")}) badge
    WHERE ${registeredSupporterSql("?1")} ${visibility}`)
    .bind(
      accountId,
      Number(mode),
      now,
      env.STRIPE_PRICE_ID ?? null,
      ...(profileId === undefined ? [] : [profileId, supporterBadgeConsentVersion]),
    )
    .first<number>("start_ms");
  return row === null ? null : supporterBadgeMonths(row, now);
}

function badgeEnvironment(env: Env) {
  return [
    Number(env.APP_ORIGIN === "https://tetraboard.net"),
    Number(configuredMembershipMode(env) !== undefined),
    Date.now(),
  ] as const;
}

const currentSelection = `v.account_id=?1 AND v.livemode=?3
  AND v.stripe_account_id=p.account_id AND v.database_id=b.database_id AND v.database_opened_at_ms=b.opened_at_ms`;

export async function readBadgeVisibility(
  env: Env,
  identity: SupporterIdentity,
  viewerRef: string,
) {
  const badge = badgeSql(env, "?1", "?3", "?5", "?4=1", "?7");
  const values = badgeEnvironment(env);
  const row = await env.APP_DB.prepare(`WITH badge AS (${badge})
    SELECT badge.interval_id AS intervalId,badge.start_ms AS startMs,badge.until_ms AS untilMs,
      v.revision, v.interval_id IS NOT NULL AND v.consent_version=?6
        AND (badge.interval_id IS NULL OR v.interval_id=badge.interval_id) AS enabled
    FROM oauth_write_boundary b LEFT JOIN payment_stripe_accounts p ON p.id=1 AND p.livemode=?3
    LEFT JOIN supporter_badge_visibility v ON ${currentSelection}
    LEFT JOIN badge ON 1
    WHERE b.id=1 AND ${supporterSessionSql("?1", "?2")}`)
    .bind(
      identity.accountId,
      identity.sessionId,
      ...values,
      supporterBadgeConsentVersion,
      env.STRIPE_PRICE_ID ?? null,
    )
    .first<{
      intervalId: string | null;
      revision: string | null;
      enabled: number;
      startMs: number | null;
      untilMs: number | null;
    }>();
  return (
    row &&
    ({
      intervalId: row.intervalId,
      revision: row.revision,
      enabled: Boolean(row.enabled),
      viewerRef,
      supporterBadgeMonths:
        row.startMs === null ? null : supporterBadgeMonths(row.startMs, values[2]),
      badgeUntil: row.untilMs === null ? null : new Date(row.untilMs).toISOString(),
      serverTimeMs: values[2],
    } satisfies SupporterBadgeVisibility)
  );
}

export async function saveBadgeVisibility(
  env: Env,
  identity: SupporterIdentity,
  input: SupporterBadgeVisibilityInput,
) {
  const current = badgeSql(env, "?1", "?3", "?5", "?4=1", "?11");
  const result = await env.APP_DB.prepare(`INSERT INTO supporter_badge_visibility
    (stripe_account_id,livemode,account_id,interval_id,revision,consent_version,selected_at_ms,database_id,database_opened_at_ms)
    SELECT p.account_id,?3,?1,CASE WHEN ?6 THEN ?7 END,?9,CASE WHEN ?6 THEN ?10 END,
      CASE WHEN ?6 THEN ?5 END,b.database_id,b.opened_at_ms
    FROM payment_stripe_accounts p JOIN oauth_write_boundary b ON b.id=1
    LEFT JOIN supporter_badge_visibility v ON ${currentSelection}
    WHERE p.id=1 AND p.livemode=?3 AND ${paymentWritesOpen(env)}
      AND ${supporterSessionSql("?1", "?2")} AND v.revision IS ?8
      AND (?6=0 OR (?7 IS NOT NULL AND EXISTS(SELECT 1 FROM (${current}) badge WHERE badge.interval_id=?7)))
    ON CONFLICT DO UPDATE SET interval_id=excluded.interval_id,revision=excluded.revision,
      consent_version=excluded.consent_version,selected_at_ms=excluded.selected_at_ms,
      database_id=excluded.database_id,database_opened_at_ms=excluded.database_opened_at_ms`)
    .bind(
      identity.accountId,
      identity.sessionId,
      ...badgeEnvironment(env),
      Number(input.enabled),
      input.intervalId,
      input.revision,
      crypto.randomUUID(),
      supporterBadgeConsentVersion,
      env.STRIPE_PRICE_ID ?? null,
    )
    .run();
  return result.meta.changes === 1;
}

export async function withdrawSupporterBadgeStatements(env: Env, deletion: DeletionScope) {
  const guard = deletionGuard(deletion);
  const { APP_DB: db, PAYMENT_CORRELATION_SECRET: secret } = env;
  const correlator = secret ? await createPaymentCorrelator(secret)(deletion.accountId) : "";
  return [
    db
      .prepare(`DELETE FROM payment_badge_periods AS p WHERE (correlator=?2
      OR correlator IN (SELECT correlator FROM payment_accounts WHERE account_id=?1)
      OR subscription_id IN (SELECT subscription_id FROM payment_subscriptions WHERE account_id=?1)
      OR EXISTS(SELECT 1 FROM payment_checkout_attempts a WHERE a.account_id=?1
        AND a.stripe_account_id=p.stripe_account_id AND a.livemode=p.livemode AND a.correlator=p.correlator))
      AND ${guard.sql}`)
      .bind(...guard.params(correlator)),
    db
      .prepare(`DELETE FROM payment_badge_history WHERE account_id=?1 AND ${guard.sql}`)
      .bind(...guard.params()),
    db
      .prepare(`DELETE FROM supporter_badge_visibility WHERE account_id=?1 AND ${guard.sql}`)
      .bind(...guard.params()),
  ];
}
