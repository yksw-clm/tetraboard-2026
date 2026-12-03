import type { PaymentConfig } from "./config";
import { confirmMissingPayment, readMissingCandidate } from "./paymentRecoveryStore";
import { createStripeClient, stripeReconciliationError } from "./stripe";
import { readRecordedStripeAccount, stripePriceMatches } from "./stripeAccountBinding";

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
    await stripe.subscriptions.retrieve(id);
    return false;
  } catch (error) {
    if (stripeReconciliationError(error, true) !== "missing")
      throw new Error("Stripe subscription verification failed");
  }

  if (!(await stripePriceMatches(stripe, config))) return false;
  const account = await stripe.accounts.retrieve(null);
  if (account.id !== recordedAccount) return false;
  return confirmMissingPayment(
    db,
    id,
    candidate,
    { id: recordedAccount, livemode: config.livemode },
    Date.now(),
  );
}
