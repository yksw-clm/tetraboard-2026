import { startSupporterWithdrawal } from "../adapters/payments/supporterWithdrawal";
import { refundWithdrawalAccounts } from "../adapters/payments/withdrawalWebhook";
import { recordStripeWebhook } from "../adapters/payments/stripeWebhookReceipt";
import { Hono, type Context } from "hono";
import { readCheckoutSession } from "../adapters/payments/checkoutSessions";
import { connectSupporter } from "../adapters/payments/supporterAccess";
import { paymentConfig, type PaymentConfig } from "../adapters/payments/config";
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
      (event.account !== undefined &&
        event.account !== null &&
        event.account !== stripeAccountId) ||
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
  const scope = {
    db: c.env.APP_DB,
    stripeAccountId,
    livemode: config.livemode,
    databaseId: c.env.OAUTH_WRITE_DB_ID,
  };
  try {
    const receipt = await recordStripeWebhook(scope, event);
    if (!receipt.allowed) return c.body(null, 503);
    if (receipt.inserted)
      c.executionCtx.waitUntil(reconcileStripeReceipt(c.env, scope, receipt, config, client));
  } catch {
    console.info("Payment webhook receipt", { failed: 1 });
    return c.body(null, 500);
  }
  return c.body(null, 200);
}

async function reconcileStripeReceipt(
  env: Env,
  scope: Parameters<typeof recordStripeWebhook>[0],
  receipt: Awaited<ReturnType<typeof recordStripeWebhook>>,
  config: PaymentConfig,
  client: ReturnType<typeof createStripeClient>,
) {
  if (receipt.refundCharge) {
    const accounts = await refundWithdrawalAccounts(scope, receipt.refundCharge);
    await Promise.all(accounts.map((account) => startSupporterWithdrawal(env, account)));
  } else if (receipt.sessionId) {
    await reconcileCheckoutWebhook(env, client, receipt.sessionId, receipt.subscriptionId);
  } else if (receipt.subscriptionId) {
    await reconcileReceivedPaymentWebhook(env.APP_DB, config, client, receipt.subscriptionId);
  }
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
