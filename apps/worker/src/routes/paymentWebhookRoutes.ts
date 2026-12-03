import { receivePaymentWebhook, reconcileSubscription } from "@tetraboard/context-payments";
import { Hono } from "hono";
import { paymentConfig } from "../adapters/payments/config";
import { paymentReconciliation } from "../adapters/payments/reconciliation";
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

  try {
    if (!(await readRecordedStripeAccount(c.env.APP_DB, config.livemode))) return c.body(null, 503);
  } catch {
    return c.body(null, 503);
  }

  const reconciliation = paymentReconciliation(c.env.APP_DB, config, client);
  let id: string | null;
  try {
    id = await receivePaymentWebhook(reconciliation.store, event, Date.now());
  } catch {
    console.info("Payment webhook receipt", { failed: 1 });
    return c.body(null, 500);
  }
  if (id) {
    c.executionCtx.waitUntil(
      reconcileSubscription(reconciliation, id).then(({ failed }) => {
        if (failed) console.info("Payment webhook reconciliation", { failed: 1 });
      }),
    );
  }
  return c.body(null, 200);
});
