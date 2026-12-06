import type { SubscriptionLease } from "@tetraboard/context-payments";
import {
  requestSubscriptionFromOperation,
  restrictObservedCheckout,
  settleCheckoutReceipts,
} from "./paymentOperationReceipts";
import { stopBadgeHistory } from "./paymentBadgeRestriction";
import { recordDuplicateCheckout } from "./purchaseReview";
import { queueDeletedSupporter } from "./supporterHandoff";

export type CheckoutObservationScope = { db: D1Database; accountId: string; livemode: boolean };
export type CheckoutSessionEvidence = {
  session_id: string;
  attempt_id: string | null;
  account_id: string | null;
  correlator: string | null;
  customer_id: string | null;
  subscription_id: string | null;
  price_id: string | null;
  status: string | null;
  terms_consent: string | null;
  expires_at_ms: number | null;
  verified: number;
  issue: string | null;
  consent_offer_version: string | null;
};
type CheckoutObservationRow = CheckoutSessionEvidence & {
  requested_gen: number;
  reconciled_gen: number;
  checked_at_ms: number | null;
  owner_scan_after: string | null;
  observation_revision: number;
};

export function readCheckoutObservation(scope: CheckoutObservationScope, sessionId: string) {
  return scope.db
    .prepare(`SELECT * FROM payment_checkout_sessions
    WHERE session_id=? AND stripe_account_id=? AND livemode=?`)
    .bind(sessionId, scope.accountId, Number(scope.livemode))
    .first<CheckoutObservationRow>();
}

type SubscriptionObservation = { subscriptionId: string; lease: SubscriptionLease };

function recordObservationStatement(
  scope: CheckoutObservationScope,
  before: CheckoutObservationRow | null,
  observed: CheckoutSessionEvidence,
  now: number,
  source?: SubscriptionObservation,
) {
  const generation = before?.requested_gen ?? 1;
  return scope.db
    .prepare(`INSERT INTO payment_checkout_sessions
    (session_id,stripe_account_id,livemode,attempt_id,account_id,correlator,customer_id,subscription_id,
      price_id,status,terms_consent,expires_at_ms,verified,issue,consent_offer_version,requested_gen,
      reconciled_gen,checked_at_ms,next_attempt_at_ms,observation_revision)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?16,?17,?17,1
    WHERE EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?2 AND livemode=?3)
      AND NOT EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
      AND (?18 IS NULL OR EXISTS(SELECT 1 FROM payment_checkout_sessions
        WHERE session_id=?1 AND stripe_account_id=?2 AND livemode=?3 AND observation_revision=?18 AND requested_gen=?16))
      AND (?19 IS NULL OR EXISTS(SELECT 1 FROM payment_subscriptions
        WHERE subscription_id=?19 AND requested_gen=?20 AND lease_token=?21 AND lease_expires_at_ms>=?17))
    ON CONFLICT(session_id) DO UPDATE SET
      attempt_id=COALESCE(excluded.attempt_id,attempt_id), account_id=COALESCE(excluded.account_id,account_id),
      correlator=COALESCE(excluded.correlator,correlator),customer_id=COALESCE(excluded.customer_id,customer_id),
      subscription_id=COALESCE(excluded.subscription_id,subscription_id),price_id=COALESCE(excluded.price_id,price_id),
      status=excluded.status,terms_consent=excluded.terms_consent,expires_at_ms=excluded.expires_at_ms,
      verified=excluded.verified,issue=excluded.issue,consent_offer_version=excluded.consent_offer_version,
      reconciled_gen=?16,checked_at_ms=?17,next_attempt_at_ms=?17,owner_scan_after=NULL,
      observation_revision=observation_revision+1
    WHERE stripe_account_id=?2 AND livemode=?3 AND observation_revision=?18 AND requested_gen=?16`)
    .bind(
      observed.session_id,
      scope.accountId,
      Number(scope.livemode),
      observed.attempt_id,
      observed.account_id,
      observed.correlator,
      observed.customer_id,
      observed.subscription_id,
      observed.price_id,
      observed.status,
      observed.terms_consent,
      observed.expires_at_ms,
      observed.verified,
      observed.issue,
      observed.consent_offer_version,
      generation,
      now,
      before?.observation_revision ?? null,
      source?.subscriptionId ?? null,
      source?.lease.generation ?? null,
      source?.lease.token ?? null,
    );
}

export function withoutCheckoutConsent(
  evidence: CheckoutSessionEvidence,
  issue = "ownership",
): CheckoutSessionEvidence {
  return { ...evidence, verified: 0, terms_consent: null, consent_offer_version: null, issue };
}

function preserveTerminalAssociation(
  before: CheckoutObservationRow | null,
  observed: CheckoutSessionEvidence,
) {
  if (
    !before ||
    before.status !== "complete" ||
    (observed.status === "complete" &&
      before.subscription_id === observed.subscription_id &&
      before.customer_id === observed.customer_id &&
      (before.verified !== 1 ||
        ((observed.attempt_id === null || before.attempt_id === observed.attempt_id) &&
          (observed.correlator === null || before.correlator === observed.correlator))))
  )
    return observed;
  // Once linked, a contradictory response invalidates the proof without moving it to another contract.
  return {
    ...observed,
    status: before.status,
    attempt_id: before.attempt_id,
    account_id: before.account_id,
    correlator: before.correlator,
    customer_id: before.customer_id,
    subscription_id: before.subscription_id,
    price_id: before.price_id,
    expires_at_ms: before.expires_at_ms,
    verified: 0,
    terms_consent: null,
    consent_offer_version: null,
    issue: "ownership",
  };
}

export async function saveCheckoutObservation(
  scope: CheckoutObservationScope,
  before: CheckoutObservationRow | null,
  evidence: CheckoutSessionEvidence,
  appSession: boolean,
  source?: SubscriptionObservation,
  confirmed = true,
) {
  const known = appSession || Boolean(before?.attempt_id || before?.correlator);
  const observed = preserveTerminalAssociation(before, evidence);
  if (known && observed.issue === "unrelated") observed.issue = "ownership";
  const now = Date.now();
  const newFacts =
    !before ||
    before.checked_at_ms === null ||
    (Object.keys(observed) as (keyof CheckoutSessionEvidence)[]).some(
      (key) => observed[key] !== before[key],
    );
  const needsSubscription =
    !source &&
    known &&
    observed.status === "complete" &&
    (newFacts || before?.reconciled_gen !== before?.requested_gen);
  const subscriptionId = observed.subscription_id;
  const statements = [recordObservationStatement(scope, before, observed, now, source)];
  if (needsSubscription && subscriptionId)
    statements.push(requestSubscriptionFromOperation(scope.db, subscriptionId, now, true));
  if (observed.account_id && newFacts)
    statements.push(...queueDeletedSupporter(scope.db, observed.account_id, now));
  if (known && subscriptionId && observed.issue) {
    statements.push(restrictObservedCheckout(scope, subscriptionId, observed.session_id));
    if (confirmed)
      statements.push(
        ...stopBadgeHistory(
          scope,
          subscriptionId,
          now,
          `EXISTS(SELECT 1 FROM payment_checkout_sessions WHERE session_id=?5 AND subscription_id=?3
        AND stripe_account_id=?1 AND livemode=?2 AND checked_at_ms=?4 AND status='complete'
        AND issue IS NOT NULL AND issue<>'unrelated' AND requested_gen=reconciled_gen)`,
          observed.session_id,
        ),
      );
  }
  if (observed.attempt_id)
    statements.push(recordDuplicateCheckout(scope, observed.attempt_id, now));
  statements.push(settleCheckoutReceipts(scope.db, observed.session_id, now));

  const [saved] = await scope.db.batch(statements);
  return saved.meta.changes === 1 ? { observed, needsSubscription } : null;
}
