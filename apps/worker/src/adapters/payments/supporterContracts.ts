import type Stripe from "stripe";
import { stripeReadUnavailable } from "./stripe";
import { stripeReadResponse, stripeSubscription } from "./stripeReads";
import { paymentConfig } from "./config";
import { readRecordedStripeAccount } from "./stripeAccountBinding";
import {
  checkSupporterConnection,
  customerSubscriptions,
  isEnded,
  isSupporterSubscription,
  readPaymentOwner,
  stripeCustomer,
  stripeScope,
  supporterSubscriptionPrice,
  type SupporterConnection,
  type SupporterEnvironment,
} from "./supporterAccess";

export type Cancellation = {
  id: string;
  account_id: string;
  stripe_account_id: string;
  livemode: number;
  origin: string;
  correlator: string;
  price_id: string;
  customer_id: string;
  subscription_id: string;
  accepted_at_ms: number;
  first_sent_at_ms: number | null;
  first_reflected_at_ms: number | null;
  confirmed_at_ms: number | null;
  status: string;
  renewal_scan_after: string | null;
  renewal_checked_at_ms: number | null;
  renewal_gen: number;
};

type LocalContract = {
  subscription_id: string;
  stripe_customer_id: string;
  paid_through_ms: number | null;
  reconciled_price_id: string | null;
};

export type ManagedSubscription = {
  subscription: Stripe.Subscription;
  correlator: string;
  priceId: string;
  customerId: string;
  paidThroughMs: number | null;
  request: Cancellation | null;
};

export type CancellationScope = Pick<
  SupporterConnection,
  "db" | "env" | "accountId" | "livemode" | "config"
>;

export async function cancellationScope(
  env: SupporterEnvironment,
): Promise<CancellationScope | null> {
  const config = paymentConfig(env);
  if (!config || env.PAYMENT_ACCOUNT_SETUP_ID) return null;
  const accountId = await readRecordedStripeAccount(env.APP_DB, config.livemode);
  return accountId ? { accountId, livemode: config.livemode, db: env.APP_DB, env, config } : null;
}

export function lookupCancellation(connection: CancellationScope, subscriptionId: string) {
  return connection.db
    .prepare(`SELECT * FROM payment_cancellation_requests
    WHERE stripe_account_id=? AND livemode=? AND subscription_id=?`)
    .bind(...stripeScope(connection), subscriptionId)
    .first<Cancellation>();
}

export async function readOwnedSubscription(
  connection: SupporterConnection,
  accountId: string,
  id: string,
) {
  const owner = await readPaymentOwner(
    connection.db,
    accountId,
    connection.config.correlationSecret,
  );
  if (!owner.valid || !owner.customerId) return null;
  const subscription = stripeReadResponse(
    await connection.stripe.subscriptions.retrieve(id),
    stripeSubscription,
  );
  const priceId = await supporterSubscriptionPrice(connection, id);
  if (
    subscription.id !== id ||
    !isSupporterSubscription(subscription, connection, owner.customerId, owner.correlator, priceId)
  )
    return null;
  return { subscription, customerId: owner.customerId, correlator: owner.correlator, priceId };
}

export async function managedSubscription(connection: SupporterConnection, accountId: string) {
  const local = await localContract(connection, accountId);
  if (!local || local === "review") return local;
  const owned = await readOwnedSubscription(connection, accountId, local.subscription_id);
  if (
    !owned ||
    local.stripe_customer_id !== owned.customerId ||
    !(await stripeCustomer(connection, owned.customerId))
  )
    return "review" as const;
  const contracts = await customerSubscriptions(connection, owned.customerId, owned.correlator);
  const open = contracts?.filter((subscription) => !isEnded(subscription));
  if (
    !contracts ||
    !contracts.some(({ id }) => id === owned.subscription.id) ||
    open?.some(({ id }) => id !== owned.subscription.id)
  )
    return "review" as const;
  const request = await lookupCancellation(connection, local.subscription_id);
  if (request && request.account_id !== accountId) return "review" as const;
  return { ...owned, paidThroughMs: local.paid_through_ms, request } satisfies ManagedSubscription;
}

export async function localContract(connection: CancellationScope, accountId: string) {
  const db = connection.db;
  const rows = await db
    .prepare(`SELECT subscription_id,stripe_customer_id,paid_through_ms,reconciled_price_id
    FROM payment_subscriptions WHERE account_id=? AND match_state='matched'
      AND (status IS NULL OR (status NOT IN ('canceled','incomplete_expired') AND ended_at_ms IS NULL))
    ORDER BY subscription_id LIMIT 2`)
    .bind(accountId)
    .all<LocalContract>();
  if (rows.results.length > 1) return "review" as const;
  let local = rows.results[0];
  if (!local) {
    const last = await db
      .prepare(`SELECT c.subscription_id,c.customer_id AS stripe_customer_id,s.paid_through_ms,s.reconciled_price_id
      FROM payment_cancellation_requests c LEFT JOIN payment_subscriptions s ON s.subscription_id=c.subscription_id
      WHERE c.account_id=? AND c.stripe_account_id=? AND c.livemode=? ORDER BY c.accepted_at_ms DESC LIMIT 1`)
      .bind(accountId, ...stripeScope(connection))
      .first<LocalContract>();
    if (!last) return null;
    local = last;
  }
  return local;
}

async function recordManagementConflict(
  env: SupporterEnvironment,
  accountId: string,
  startedAt: number,
) {
  await env.APP_DB.prepare(`UPDATE payment_subscriptions SET management_conflict_at_ms=?
    WHERE account_id=? AND match_state='matched'
      AND (management_conflict_at_ms IS NULL OR management_conflict_at_ms<=?)`)
    .bind(startedAt, accountId, startedAt)
    .run();
}

export async function checkManagementContract(env: SupporterEnvironment, accountId: string) {
  const startedAt = Date.now();
  const binding = await checkSupporterConnection(env);
  if (binding.status !== "matched") {
    if (binding.status === "rejected" && (await cancellationScope(env)))
      await recordManagementConflict(env, accountId, startedAt);
    return binding;
  }
  const { connection } = binding;
  try {
    const target = await managedSubscription(connection, accountId);
    if (target === "review") await recordManagementConflict(env, accountId, startedAt);
    else if (target)
      await env.APP_DB.prepare(`UPDATE payment_subscriptions SET management_conflict_at_ms=NULL
      WHERE subscription_id=? AND account_id=? AND management_conflict_at_ms<=?`)
        .bind(target.subscription.id, accountId, startedAt)
        .run();
    return { status: "matched", target, connection } as const;
  } catch (error) {
    if (stripeReadUnavailable(error)) return { status: "offline" } as const;
    await recordManagementConflict(env, accountId, startedAt);
    return { status: "rejected" } as const;
  }
}
