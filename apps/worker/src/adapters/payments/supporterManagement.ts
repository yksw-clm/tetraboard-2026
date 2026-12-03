import { reconciledCheckoutPrice } from "./subscriptionPrice";
import type { SupporterManagement } from "@tetraboard/protocol";
import { createPaymentCorrelator } from "./correlator";
import { readD1SupporterMemberships } from "./paymentMemberships";
import {
  databaseNow,
  isEnded,
  paymentWritesOpen,
  readPaymentOwner,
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
import { canOfferCardUpdate } from "./supporterPortal";

const confirmationLifetimeMs = 15 * 60_000;
const iso = (ms: number | null | undefined) => (ms == null ? null : new Date(ms).toISOString());

type CancellationTarget = { subscriptionId: string; customerId: string; correlator: string };

function cancellationTokenDigest(
  connection: CancellationScope,
  identity: SupporterIdentity,
  target: CancellationTarget,
  expiry: number,
  use: "cancel" | "portal",
) {
  return createPaymentCorrelator(connection.config.correlationSecret)(
    JSON.stringify([
      "supporter-management-v1",
      use,
      connection.env.APP_ORIGIN,
      connection.accountId,
      connection.livemode,
      identity.accountId,
      identity.sessionId,
      target.subscriptionId,
      target.customerId,
      target.correlator,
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
) {
  const local = await localContract(connection, identity.accountId);
  if (!local || local === "review") return null;
  const request = await lookupCancellation(connection, local.subscription_id);
  if (request?.account_id !== identity.accountId) return null;
  const membership = (
    await readD1SupporterMemberships(connection.db, [identity.accountId], Date.now())
  ).get(identity.accountId);
  return {
    state: "pending",
    paidThrough: iso(local.paid_through_ms),
    membership: { active: membership?.active ?? false, until: iso(membership?.until) },
    acceptedAt: iso(request.accepted_at_ms),
    stripeConfirmedAt: iso(request.first_reflected_at_ms),
    cardUpdateAvailable: false,
    confirmationToken:
      request.status === "pending"
        ? await pendingToken(connection, identity, {
            subscriptionId: request.subscription_id,
            customerId: request.customer_id,
            correlator: request.correlator,
          })
        : undefined,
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
  const subscription = details?.subscription;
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
    cardUpdateAvailable: Boolean(
      subscription && !isEnded(subscription) && canOfferCardUpdate(connection, subscription),
    ),
  };
  if (details && (state === "ready" || state === "pending"))
    view.confirmationToken = await pendingToken(connection, identity, {
      subscriptionId: details.subscription.id,
      customerId: details.customerId,
      correlator: details.correlator,
    });
  if (details && view.cardUpdateAvailable)
    view.cardUpdateToken = await pendingToken(
      connection,
      identity,
      {
        subscriptionId: details.subscription.id,
        customerId: details.customerId,
        correlator: details.correlator,
      },
      "portal",
    );
  return view;
}

export async function acceptCancellation(
  connection: CancellationScope,
  identity: SupporterIdentity,
  confirmation: string,
) {
  const expiry = confirmationExpiry(confirmation);
  if (expiry === null) return null;
  const local = await localContract(connection, identity.accountId);
  if (!local || local === "review") return null;
  const owner = await readPaymentOwner(
    connection.db,
    identity.accountId,
    connection.config.correlationSecret,
  );
  if (!owner.valid || !owner.customerId || owner.customerId !== local.stripe_customer_id)
    return null;
  const target = {
    subscriptionId: local.subscription_id,
    customerId: owner.customerId,
    correlator: owner.correlator,
  };
  if (!(await verifyManagementToken(connection, identity, target, confirmation, "cancel")))
    return null;
  const { db, env } = connection;
  const priceId =
    (await reconciledCheckoutPrice(
      db,
      connection.accountId,
      connection.livemode,
      target.subscriptionId,
    )) ?? connection.config.priceId;
  await db
    .prepare(`INSERT INTO payment_cancellation_requests
    (id, account_id, correlator, stripe_account_id, livemode, origin, price_id, customer_id, subscription_id, accepted_at_ms)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,${databaseNow}
    WHERE ${supporterSessionSql("?2", "?10")} AND ${paymentWritesOpen(env)} AND ?11>${databaseNow}
      AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?4 AND livemode=?5)
      AND EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=?2 AND correlator=?3 AND stripe_customer_id=?8)
      AND EXISTS(SELECT 1 FROM payment_subscriptions WHERE subscription_id=?9 AND account_id=?2
        AND stripe_customer_id=?8 AND match_state='matched')
    ON CONFLICT DO NOTHING`)
    .bind(
      crypto.randomUUID(),
      identity.accountId,
      target.correlator,
      ...stripeScope(connection),
      env.APP_ORIGIN,
      priceId,
      target.customerId,
      target.subscriptionId,
      identity.sessionId,
      expiry,
    )
    .run();
  const request = await lookupCancellation(connection, target.subscriptionId);
  return request?.account_id === identity.accountId ? request : null;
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
    },
    token,
    "portal",
  );
}
