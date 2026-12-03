import type { PaymentConfig } from "./config";
import { confirmMissingPayment, readMissingCandidate } from "./paymentRecoveryStore";
import { createStripeClient, stripeReconciliationError } from "./stripe";
import { stripeReadResponse, stripeSubscription } from "./stripeReads";
import { checkStripeAccountBinding, readRecordedStripeAccount } from "./stripeAccountBinding";

export async function confirmMissingSubscription(
  db: D1Database,
  config: PaymentConfig,
  id: string,
) {
  const recordedAccount = await readRecordedStripeAccount(db, config.livemode);
  if (!recordedAccount) return false;
  const candidate = await readMissingCandidate(db, id);
  if (!candidate) return false;

  const stripe = createStripeClient(config.secretKey);
  try {
    stripeReadResponse(await stripe.subscriptions.retrieve(id), stripeSubscription);
    return false;
  } catch (error) {
    if (stripeReconciliationError(error, true) !== "missing")
      throw new Error("Stripe subscription verification failed");
  }

  const binding = await checkStripeAccountBinding(db, config, stripe);
  if (binding.status === "unavailable") throw new Error("Stripe account verification failed");
  if (binding.status !== "matched" || binding.accountId !== recordedAccount) return false;
  return confirmMissingPayment(binding, id, candidate, Date.now());
}
