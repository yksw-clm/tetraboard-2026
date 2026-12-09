import { reconciledCheckoutPrice } from "./subscriptionPrice";
import { stripeObjectId } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { activeGuestMergeSql } from "../account/guestLinks";
import { sessionExpiryMsSql } from "../account/sessionExpiry";
import { newOAuthWritesOpen } from "../account/oauthWriteBoundary";
import { oauthDatabaseNow } from "../account/providerAuthorizationClock";
import { accountNotDeletedSql } from "../../db/deletionGuard";
import { oauthCredentialProvidersSql } from "../../db/oauthCredentialProviders";
import { createPaymentCorrelator } from "./correlator";
import { paymentConfig, type PaymentConfig } from "./config";
import { createStripeClient, paymentCorrelatorMetadataKey } from "./stripe";
import {
  stripeCustomerResponse,
  stripeReadResponse,
  stripeRows,
  stripeSubscription,
} from "./stripeReads";
import {
  checkStripeAccountBinding,
  type MatchedStripeAccountBinding,
} from "./stripeAccountBinding";

export type SupporterIdentity = { accountId: string; sessionId: string };
export type SupporterEnvironment = Pick<
  Env,
  "APP_DB" | "APP_ORIGIN" | "PAYMENT_ACCOUNT_SETUP_ID" | "OAUTH_WRITE_DB_ID"
> &
  Parameters<typeof paymentConfig>[0] & {
    SUPPORTER_CHECKOUT_ENABLED?: string;
    SUPPORTER_CHECKOUT_OFFER_VERSION?: string;
    SUPPORTER_SANDBOX_ACCOUNT_ID?: string;
    SUPPORTER_LIVE_ACCOUNT_ID?: string;
    SUPPORTER_PORTAL_CONFIGURATION_ID?: string;
    SUPPORTER_PORTAL_PAYMENT_METHOD_CONFIGURATION_ID?: string;
  };

export const databaseNow = oauthDatabaseNow;
export const paymentWritesOpen = (env: SupporterEnvironment) =>
  newOAuthWritesOpen(env.OAUTH_WRITE_DB_ID);
export const registeredSupporterSql = (accountId: string) =>
  `EXISTS(SELECT 1 FROM user u WHERE u.id=${accountId} AND COALESCE(u.isAnonymous,0)=0
    AND u.profileCompleted=1)
  AND EXISTS(SELECT 1 FROM account a WHERE a.userId=${accountId}
    AND a.providerId IN (${oauthCredentialProvidersSql}) AND a.accountId<>'')
  AND ${accountNotDeletedSql(accountId)}`;

export const supporterSessionSql = (accountId: string, sessionId: string) =>
  `${registeredSupporterSql(accountId)}
  AND EXISTS(SELECT 1 FROM session s WHERE s.id=${sessionId} AND s.userId=${accountId}
    AND ${sessionExpiryMsSql("s.expiresAt")}>${databaseNow})
  AND NOT EXISTS(SELECT 1 ${activeGuestMergeSql(accountId, sessionId, databaseNow)})`;

export async function validSupporterSession(
  env: SupporterEnvironment,
  identity: SupporterIdentity,
) {
  return Boolean(
    await env.APP_DB.prepare(`SELECT 1 WHERE ${supporterSessionSql("?1", "?2")}`)
      .bind(identity.accountId, identity.sessionId)
      .first(),
  );
}

export async function supporterWritesAvailable(env: SupporterEnvironment) {
  return Boolean(await env.APP_DB.prepare(`SELECT 1 WHERE ${paymentWritesOpen(env)}`).first());
}

export type SupporterConnection = MatchedStripeAccountBinding & {
  stripe: Stripe;
  config: PaymentConfig;
  env: SupporterEnvironment;
};

export async function checkSupporterConnection(env: SupporterEnvironment) {
  if (env.PAYMENT_ACCOUNT_SETUP_ID) return { status: "rejected" } as const;
  const config = paymentConfig(env);
  if (!config) return { status: "rejected" } as const;
  const stripe = createStripeClient(config.secretKey);
  const binding = await checkStripeAccountBinding(env.APP_DB, config, stripe);
  if (binding.status === "matched")
    return { status: "matched", connection: { ...binding, stripe, config, env } } as const;
  return {
    status: binding.status === "unavailable" && binding.transient ? "offline" : "rejected",
  } as const;
}

export async function connectSupporter(
  env: SupporterEnvironment,
): Promise<SupporterConnection | null> {
  const result = await checkSupporterConnection(env);
  return result.status === "matched" ? result.connection : null;
}

export function stripeScope(connection: Pick<SupporterConnection, "accountId" | "livemode">) {
  return [connection.accountId, Number(connection.livemode)] as const;
}

export function isEnded(subscription: Stripe.Subscription) {
  return (
    subscription.status === "canceled" ||
    subscription.status === "incomplete_expired" ||
    Boolean(subscription.ended_at)
  );
}

export function isSupporterSubscription(
  subscription: Stripe.Subscription,
  connection: SupporterConnection,
  customerId: string,
  correlator: string,
  priceId = connection.config.priceId,
) {
  const [item] = subscription.items.data;
  return (
    subscription.livemode === connection.livemode &&
    stripeObjectId(subscription.customer) === customerId &&
    subscription.metadata[paymentCorrelatorMetadataKey] === correlator &&
    !subscription.items.has_more &&
    subscription.items.data.length === 1 &&
    item?.price.id === priceId &&
    item.quantity === 1
  );
}

export type PaymentOwner = { correlator: string; customerId: string | null };

export async function readPaymentOwner(db: D1Database, accountId: string, secret: string) {
  const expected = await createPaymentCorrelator(secret)(accountId);
  const row = await db
    .prepare(`SELECT correlator,stripe_customer_id AS customerId
    FROM payment_accounts WHERE account_id=?`)
    .bind(accountId)
    .first<PaymentOwner>();
  return {
    correlator: expected,
    customerId: row?.customerId ?? null,
    valid: !row || row.correlator === expected,
  };
}

export async function stripeCustomer(
  connection: SupporterConnection,
  customerId: string,
  options?: Stripe.RequestOptions,
) {
  const customer = stripeReadResponse(
    await connection.stripe.customers.retrieve(customerId, {}, options),
    stripeCustomerResponse,
  );
  return !customer.deleted &&
    customer.id === customerId &&
    customer.livemode === connection.livemode
    ? customer
    : null;
}

export async function supporterSubscriptionPrice(
  connection: SupporterConnection,
  subscriptionId: string,
) {
  return (
    (await reconciledCheckoutPrice(
      connection.db,
      connection.accountId,
      connection.livemode,
      subscriptionId,
    )) ?? connection.config.priceId
  );
}

export async function customerSubscriptions(
  connection: SupporterConnection,
  customerId: string,
  correlator: string,
) {
  const subscriptions: Stripe.Subscription[] = [];
  const pages = stripeRows(
    (starting_after) =>
      connection.stripe.subscriptions.list({
        customer: customerId,
        status: "all",
        limit: 100,
        starting_after,
      }),
    undefined,
    stripeSubscription,
  );
  for await (const subscription of pages) {
    if (
      subscriptions.length >= 300 ||
      !isSupporterSubscription(
        subscription,
        connection,
        customerId,
        correlator,
        await supporterSubscriptionPrice(connection, subscription.id),
      )
    )
      return null;
    subscriptions.push(subscription);
  }
  return subscriptions;
}

export function hostedStripeUrl(value: string | null, host: string) {
  if (!value) return null;
  const url = URL.parse(value);
  return url?.origin === `https://${host}` && !url.username && !url.password ? value : null;
}
