import type { PaymentConfig } from "./config";
import { confirmMissingPayment, readMissingCandidate } from "./paymentRecoveryStore";
import { createStripeClient, stripeReconciliationError } from "./stripe";

export async function confirmMissingSubscription(
  db: D1Database,
  config: PaymentConfig,
  id: string,
) {
  const candidate = await readMissingCandidate(db, id);
  if (!candidate) return false;

  const stripe = createStripeClient(config.secretKey);
  try {
    await stripe.subscriptions.retrieve(id);
    return false;
  } catch (error) {
    if (stripeReconciliationError(error, true) !== "missing")
      throw new Error("Stripe subscription verification failed");
  }

  const price = await stripe.prices.retrieve(config.priceId);
  if (price.id !== config.priceId || price.livemode !== config.livemode) return false;
  return confirmMissingPayment(db, id, candidate, Date.now());
}
