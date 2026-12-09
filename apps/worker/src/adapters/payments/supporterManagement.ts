import {
  cancellationTargetSql,
  localCancellationTarget,
  localCancellationTargetIsCurrent,
  type CancellationTarget,
} from "./cancellationTarget";
import type { SupporterManagement } from "@tetraboard/protocol";
import { createPaymentCorrelator } from "./correlator";
import { readD1SupporterMemberships } from "./paymentMemberships";
import {
  databaseNow,
  isEnded,
  paymentWritesOpen,
  stripeScope,
  supporterSessionSql,
  supporterWritesAvailable,
  type SupporterConnection,
  type SupporterIdentity,
} from "./supporterAccess";
import {
  localContract,
  lookupCancellation,
  type CancellationScope,
  type ManagedSubscription,
} from "./supporterContracts";
import { verifiedCardUpdateSettings } from "./supporterPortal";

const confirmationLifetimeMs = 15 * 60_000;
const iso = (ms: number | null | undefined) => (ms == null ? null : new Date(ms).toISOString());

function cancellationTokenDigest(
  connection: CancellationScope,
  identity: SupporterIdentity,
  target: CancellationTarget,
  expiry: number,
  use: "cancel" | "portal",
) {
  return createPaymentCorrelator(connection.config.correlationSecret)(
    JSON.stringify([
      "supporter-management-v2",
      use,
      connection.env.APP_ORIGIN,
      connection.accountId,
      connection.livemode,
      identity.accountId,
      identity.sessionId,
      target.subscriptionId,
      target.customerId,
      target.correlator,
      target.priceId,
      expiry,
    ]),
  );
}

async function pendingToken(
  connection: CancellationScope,
  identity: SupporterIdentity,
  target: CancellationTarget,
  use: "cancel" | "portal" = "cancel",
) {
  if (!(await supporterWritesAvailable(connection.env))) return undefined;
  const expiry = Date.now() + confirmationLifetimeMs;
  return `${expiry}.${await cancellationTokenDigest(connection, identity, target, expiry, use)}`;
}

export async function localCancellationView(
  connection: CancellationScope,
  identity: SupporterIdentity,
  allowNew = false,
) {
  const local = await localContract(connection, identity.accountId);
  if (!local || local === "review") return null;
  const request = await lookupCancellation(connection, local.subscription_id);
  if (request && request.account_id !== identity.accountId) return null;
  const candidate = allowNew ? await localCancellationTarget(connection, identity.accountId) : null;
  const current =
    candidate &&
    (await localCancellationTargetIsCurrent(connection, identity.accountId, candidate.target));
  const token =
    current && (!request || request.status === "pending")
      ? await pendingToken(connection, identity, candidate.target)
      : undefined;
  if (!request && !token) return null;
  const membership = (
    await readD1SupporterMemberships(connection.db, [identity.accountId], Date.now())
  ).get(identity.accountId);
  return {
    state: request ? "pending" : "ready",
    paidThrough: iso(local.paid_through_ms),
    membership: { active: membership?.active ?? false, until: iso(membership?.until) },
    acceptedAt: iso(request?.accepted_at_ms),
    stripeConfirmedAt: iso(request?.first_reflected_at_ms),
    cardUpdateAvailable: false,
    confirmationToken: token,
  } satisfies SupporterManagement;
}

export async function cancellationView(
  connection: SupporterConnection,
  identity: SupporterIdentity,
  target: ManagedSubscription | "review" | null,
): Promise<SupporterManagement> {
  const now = Date.now();
  const membership = (
    await readD1SupporterMemberships(connection.db, [identity.accountId], now)
  ).get(identity.accountId);
  const details = target === "review" ? null : target;
  const request = details?.request;
  const state = !details
    ? target === "review"
      ? "review"
      : "none"
    : request?.status === "pending"
      ? "pending"
      : isEnded(details.subscription)
        ? "ended"
        : details.subscription.cancel_at_period_end
          ? "scheduled"
          : request
            ? "pending"
            : "ready";
  const view: SupporterManagement = {
    state,
    paidThrough: iso(details?.paidThroughMs),
    membership: { active: membership?.active ?? false, until: iso(membership?.until) },
    acceptedAt: iso(request?.accepted_at_ms),
    stripeConfirmedAt:
      state === "scheduled" || state === "ended" || state === "pending"
        ? iso(request?.first_reflected_at_ms)
        : null,
    cardUpdateAvailable: false,
  };
  if (!details) return view;
  const periodEnd = details.subscription.items.data[0]?.current_period_end;
  if (
    state === "ready" &&
    details.subscription.status === "active" &&
    periodEnd !== undefined &&
    periodEnd * 1000 > now
  )
    view.nextRenewalAt = iso(periodEnd * 1000);
  const managementTarget = {
    subscriptionId: details.subscription.id,
    customerId: details.customerId,
    correlator: details.correlator,
    priceId: details.priceId,
  };
  if (state === "ready" || state === "pending")
    view.confirmationToken = await pendingToken(connection, identity, managementTarget);
  if (await verifiedCardUpdateSettings(connection, identity, details))
    view.cardUpdateToken = await pendingToken(connection, identity, managementTarget, "portal");
  view.cardUpdateAvailable = Boolean(view.cardUpdateToken);
  return view;
}

export async function acceptCancellation(
  connection: CancellationScope,
  identity: SupporterIdentity,
  confirmation: string,
  verifiedTarget: ManagedSubscription | null,
) {
  const expiry = confirmationExpiry(confirmation);
  if (expiry === null) return null;
  const candidate = await localCancellationTarget(
    connection,
    identity.accountId,
    verifiedTarget?.priceId,
  );
  if (!candidate) return null;
  const { target } = candidate;
  if (
    verifiedTarget &&
    (verifiedTarget.subscription.id !== target.subscriptionId ||
      verifiedTarget.customerId !== target.customerId ||
      verifiedTarget.correlator !== target.correlator)
  )
    return null;
  if (!(await verifyManagementToken(connection, identity, target, confirmation, "cancel")))
    return null;

  const { db, env } = connection;
  return db
    .prepare(`INSERT INTO payment_cancellation_requests
    (id, account_id, correlator, stripe_account_id, livemode, origin, price_id, customer_id, subscription_id, accepted_at_ms)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,${databaseNow}
    WHERE ${supporterSessionSql("?2", "?10")} AND ${paymentWritesOpen(env)} AND ?11>${databaseNow}
      AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?4 AND livemode=?5)
      AND EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=?2 AND correlator=?3 AND stripe_customer_id=?8)
      AND ${cancellationTargetSql("?2", "?8", "?9", "?7")}
    ON CONFLICT(stripe_account_id,livemode,subscription_id) DO UPDATE SET id=id
    WHERE account_id=?2 AND correlator=?3 AND price_id=?7 AND customer_id=?8 AND origin=?6
    RETURNING *`)
    .bind(
      crypto.randomUUID(),
      identity.accountId,
      target.correlator,
      ...stripeScope(connection),
      env.APP_ORIGIN,
      target.priceId,
      target.customerId,
      target.subscriptionId,
      identity.sessionId,
      expiry,
    )
    .first<NonNullable<Awaited<ReturnType<typeof lookupCancellation>>>>();
}

function confirmationExpiry(token: string) {
  const [expiryText, signed, extra] = token.split(".");
  const expiry = Number(expiryText);
  return !extra && signed && Number.isSafeInteger(expiry) && expiry > Date.now() ? expiry : null;
}

async function verifyManagementToken(
  connection: CancellationScope,
  identity: SupporterIdentity,
  target: CancellationTarget,
  token: string,
  use: "cancel" | "portal",
) {
  const expiry = confirmationExpiry(token);
  if (expiry === null) return false;
  const expected = `${expiry}.${await cancellationTokenDigest(connection, identity, target, expiry, use)}`;
  const encoder = new TextEncoder();
  const supplied = encoder.encode(token);
  const exact = encoder.encode(expected);
  return supplied.length === exact.length && crypto.subtle.timingSafeEqual(supplied, exact);
}

export function validPortalToken(
  connection: CancellationScope,
  identity: SupporterIdentity,
  target: ManagedSubscription,
  token: string,
) {
  return verifyManagementToken(
    connection,
    identity,
    {
      subscriptionId: target.subscription.id,
      customerId: target.customerId,
      correlator: target.correlator,
      priceId: target.priceId,
    },
    token,
    "portal",
  );
}
