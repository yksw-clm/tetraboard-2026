import { stripePage, stripeReadResponse, stripeModeResource } from "./stripeReads";
import type Stripe from "stripe";
import {
  hostedStripeUrl,
  isEnded,
  paymentWritesOpen,
  stripeScope,
  supporterSessionSql,
  supporterWritesAvailable,
  validSupporterSession,
  type SupporterConnection,
  type SupporterIdentity,
} from "./supporterAccess";
import { managedSubscription, type ManagedSubscription } from "./supporterContracts";

function portalSettings({ env }: SupporterConnection) {
  const id = env.SUPPORTER_PORTAL_CONFIGURATION_ID;
  const methods = env.SUPPORTER_PORTAL_PAYMENT_METHOD_CONFIGURATION_ID;
  return id && methods ? { id, methods } : null;
}

function hasCardOverride(subscription: Stripe.Subscription) {
  const paymentTypes = subscription.payment_settings?.payment_method_types;
  return (
    subscription.default_payment_method !== null ||
    subscription.default_source !== null ||
    subscription.collection_method !== "charge_automatically" ||
    Boolean(subscription.schedule || subscription.pending_update) ||
    subscription.payment_settings?.save_default_payment_method === "on_subscription" ||
    Boolean(paymentTypes && (paymentTypes.length !== 1 || paymentTypes[0] !== "card"))
  );
}

async function portalIsCardOnly(
  connection: SupporterConnection,
  settings: NonNullable<ReturnType<typeof portalSettings>>,
) {
  const { stripe, livemode } = connection;
  const config = stripeReadResponse(
    await stripe.billingPortal.configurations.retrieve(settings.id),
    stripeModeResource,
  );
  const features = config.features;
  if (
    config.id !== settings.id ||
    config.active !== true ||
    config.livemode !== livemode ||
    config.is_default !== false ||
    config.application !== null ||
    config.login_page?.enabled !== false ||
    features?.payment_method_update?.enabled !== true ||
    features.payment_method_update.payment_method_configuration !== settings.methods ||
    features.customer_update?.enabled !== false ||
    features.invoice_history?.enabled !== false ||
    features.subscription_update?.enabled !== false ||
    features.subscription_pause?.enabled !== false ||
    features.subscription_cancel?.enabled !== false
  )
    return false;
  const methods = stripeReadResponse(
    await stripe.paymentMethodConfigurations.retrieve(settings.methods),
    stripeModeResource,
  );
  return (
    methods.id === settings.methods &&
    methods.active === true &&
    methods.livemode === livemode &&
    methods.is_default === false &&
    methods.application === null &&
    methods.parent === null &&
    methods.card?.available === true &&
    methods.card.display_preference.value === "on" &&
    Object.entries(methods).every(([key, value]) => {
      if (key === "card" || !value || typeof value !== "object") return true;
      if ("available" in value && value.available !== false) return false;
      return (
        !("display_preference" in value) ||
        (value.display_preference !== null &&
          typeof value.display_preference === "object" &&
          "value" in value.display_preference &&
          value.display_preference.value === "off")
      );
    })
  );
}

async function invoiceDefaultsAllowCardUpdate(
  connection: SupporterConnection,
  subscriptionId: string,
) {
  const [open, draft] = (
    await Promise.all([
      connection.stripe.invoices.list({ subscription: subscriptionId, status: "open", limit: 20 }),
      connection.stripe.invoices.list({ subscription: subscriptionId, status: "draft", limit: 20 }),
    ])
  ).map((page) => stripeReadResponse(page, stripePage()));
  return (
    !open.has_more &&
    !draft.has_more &&
    [...open.data, ...draft.data].every(
      (invoice) =>
        invoice.collection_method === "charge_automatically" &&
        invoice.default_payment_method === null &&
        invoice.default_source === null,
    )
  );
}

async function canOpenPortal(
  connection: SupporterConnection,
  identity: SupporterIdentity,
  target: ManagedSubscription,
) {
  return Boolean(
    await connection.db
      .prepare(`SELECT 1 WHERE ${paymentWritesOpen(connection.env)}
    AND ${supporterSessionSql("?1", "?2")}
    AND EXISTS(SELECT 1 FROM payment_stripe_accounts WHERE id=1 AND account_id=?3 AND livemode=?4)
    AND EXISTS(SELECT 1 FROM payment_accounts WHERE account_id=?1 AND correlator=?5 AND stripe_customer_id=?6)
    AND EXISTS(SELECT 1 FROM payment_subscriptions WHERE subscription_id=?7 AND account_id=?1
      AND match_state='matched' AND stripe_customer_id=?6)`)
      .bind(
        identity.accountId,
        identity.sessionId,
        ...stripeScope(connection),
        target.correlator,
        target.customerId,
        target.subscription.id,
      )
      .first(),
  );
}

export async function verifiedCardUpdateSettings(
  connection: SupporterConnection,
  identity: SupporterIdentity,
  target: ManagedSubscription,
) {
  const settings = portalSettings(connection);
  if (!settings || isEnded(target.subscription) || hasCardOverride(target.subscription))
    return null;
  try {
    return (await portalIsCardOnly(connection, settings)) &&
      (await invoiceDefaultsAllowCardUpdate(connection, target.subscription.id)) &&
      (await canOpenPortal(connection, identity, target))
      ? settings
      : null;
  } catch {
    return null;
  }
}

export async function openCardUpdate(
  connection: SupporterConnection,
  identity: SupporterIdentity,
  target: ManagedSubscription,
) {
  const { env, stripe } = connection;
  const fresh = await managedSubscription(connection, identity.accountId);
  if (
    !fresh ||
    fresh === "review" ||
    fresh.subscription.id !== target.subscription.id ||
    fresh.customerId !== target.customerId ||
    fresh.priceId !== target.priceId
  )
    return null;
  const settings = await verifiedCardUpdateSettings(connection, identity, fresh);
  if (!settings) return null;
  const returnUrl = `${env.APP_ORIGIN}/account/supporter`;
  const portal = await stripe.billingPortal.sessions.create({
    customer: fresh.customerId,
    configuration: settings.id,
    return_url: returnUrl,
    flow_data: {
      type: "payment_method_update",
      after_completion: { type: "redirect", redirect: { return_url: returnUrl } },
    },
  });
  if (
    portal.configuration !== settings.id ||
    portal.flow?.type !== "payment_method_update" ||
    portal.customer !== fresh.customerId ||
    portal.livemode !== connection.livemode ||
    !(await validSupporterSession(env, identity)) ||
    !(await supporterWritesAvailable(env))
  )
    return null;
  return hostedStripeUrl(portal.url, "billing.stripe.com");
}
