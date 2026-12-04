import { startSupporterWithdrawal } from "../adapters/payments/supporterWithdrawal";
import { recordWithdrawalRefundWebhook } from "../adapters/payments/withdrawalWebhook";
import { receivePaymentWebhook, stripeObjectId } from "@tetraboard/context-payments";
import { Hono, type Context } from "hono";
import { checkoutSessionId, readCheckoutSession } from "../adapters/payments/checkoutSessions";
import { recordCheckoutWebhook } from "../adapters/payments/paymentOperationReceipts";
import { connectSupporter } from "../adapters/payments/supporterAccess";
import { paymentConfig, type PaymentConfig } from "../adapters/payments/config";
import { D1PaymentStore } from "../adapters/payments/paymentStore";
import { reconcileReceivedPaymentWebhook } from "../adapters/payments/reconciliation";
import { createStripeClient, verifyStripeWebhook } from "../adapters/payments/stripe";
import { readRecordedStripeAccount } from "../adapters/payments/stripeAccountBinding";
import { readLimitedBody } from "./readLimitedBody";

const webhookBodyLimitBytes = 1024 * 1024;

export const paymentWebhookRoutes = new Hono<{ Bindings: Env }>();

paymentWebhookRoutes.post("/payments/stripe/webhook", async (c) => {
  if (c.env.PAYMENT_ACCOUNT_SETUP_ID) return c.body(null, 503);
  const config = paymentConfig(c.env);
  if (!config) return c.notFound();
  if (Number(c.req.header("Content-Length")) > webhookBodyLimitBytes) return c.body(null, 413);

  const client = createStripeClient(config.secretKey);
  let event: Awaited<ReturnType<typeof verifyStripeWebhook>>;
  try {
    const body = await readLimitedBody(c.req.raw, webhookBodyLimitBytes);
    if (!body) return c.body(null, 413);
    const signature = c.req.header("Stripe-Signature");
    if (!signature) return c.body(null, 400);
    event = await verifyStripeWebhook(client, body, signature, config.webhookSecret);
  } catch {
    return c.body(null, 400);
  }
  if (event.livemode !== config.livemode) return c.body(null, 400);

  let stripeAccountId: string | null;
  try {
    stripeAccountId = await readRecordedStripeAccount(c.env.APP_DB, config.livemode);
    if (
      !stripeAccountId ||
      (await c.env.APP_DB.prepare(`SELECT 1 FROM oauth_write_boundary WHERE id=1
      AND phase IN ('draining','sealed')`).first())
    )
      return c.body(null, 503);
  } catch {
    return c.body(null, 503);
  }

  return receiveStripeEvent(c, event, stripeAccountId, config, client);
});

type StripeEvent = Awaited<ReturnType<typeof verifyStripeWebhook>>;

async function receiveStripeEvent(
  c: Context<{ Bindings: Env }>,
  event: StripeEvent,
  stripeAccountId: string,
  config: PaymentConfig,
  client: ReturnType<typeof createStripeClient>,
) {
  let id: string | null;
  try {
    if (await receiveRefundEvent(c, event, stripeAccountId)) return c.body(null, 200);
    const sessionId = stripeObjectId(event.data.object);
    if (
      (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") &&
      sessionId &&
      checkoutSessionId.test(sessionId)
    ) {
      const receipt = await recordCheckoutWebhook(c.env.APP_DB, event, sessionId, stripeAccountId);
      if (receipt.inserted)
        c.executionCtx.waitUntil(
          reconcileCheckoutWebhook(c.env, client, sessionId, receipt.subscriptionId),
        );
      return c.body(null, 200);
    }
    const receipts = new D1PaymentStore(c.env.APP_DB, config.correlationSecret);
    id = await receivePaymentWebhook(receipts, event, Date.now());
  } catch {
    console.info("Payment webhook receipt", { failed: 1 });
    return c.body(null, 500);
  }
  if (id)
    c.executionCtx.waitUntil(reconcileReceivedPaymentWebhook(c.env.APP_DB, config, client, id));
  return c.body(null, 200);
}

async function reconcileCheckoutWebhook(
  env: Env,
  client: ReturnType<typeof createStripeClient>,
  sessionId: string,
  subscriptionId: string | null,
) {
  const connection = await connectSupporter(env);
  if (!connection) return;
  try {
    const observation = await readCheckoutSession(connection, sessionId);
    if (observation?.accountId) await startSupporterWithdrawal(env, observation.accountId);
  } catch {
    console.info("Checkout webhook reconciliation", { pending: 1 });
  }
  if (subscriptionId)
    await reconcileReceivedPaymentWebhook(env.APP_DB, connection.config, client, subscriptionId);
}

async function receiveRefundEvent(
  c: Context<{ Bindings: Env }>,
  event: StripeEvent,
  stripeAccountId: string,
) {
  if (
    event.type !== "refund.created" &&
    event.type !== "refund.updated" &&
    event.type !== "refund.failed" &&
    event.type !== "charge.refunded"
  )
    return false;
  const charge =
    event.type === "charge.refunded"
      ? stripeObjectId(event.data.object)
      : stripeObjectId(event.data.object.charge);
  if (!charge || !/^ch_[A-Za-z0-9_]{1,252}$/.test(charge)) return false;
  const accounts = await recordWithdrawalRefundWebhook(
    c.env.APP_DB,
    event,
    stripeAccountId,
    charge,
  );
  if (accounts.length)
    c.executionCtx.waitUntil(
      Promise.all(accounts.map((account) => startSupporterWithdrawal(c.env, account))),
    );
  return true;
}
