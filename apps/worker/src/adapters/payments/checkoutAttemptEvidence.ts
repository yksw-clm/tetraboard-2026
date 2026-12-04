import { stripeObjectId } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { createPaymentCorrelator } from "./correlator";
import type { PaymentConfig } from "./config";

export type CheckoutScope = {
  db: D1Database;
  stripe: Stripe;
  accountId: string;
  livemode: boolean;
  config: PaymentConfig;
};

export type AttemptEvidence = {
  id: string;
  account_id: string;
  correlator: string;
  offer_version: string;
  transfer_version: string | null;
  confirmation_hash: string;
  accepted_at_ms: number;
  first_sent_at_ms: number;
  expires_at_ms: number;
  customer_id: string | null;
  price_id: string;
};

export function recordedCheckoutAttempt(scope: CheckoutScope, id: string | null | undefined) {
  if (!id) return null;
  return scope.db
    .prepare(`SELECT id,account_id,correlator,offer_version,transfer_version,confirmation_hash,
    accepted_at_ms,first_sent_at_ms,expires_at_ms,customer_id,price_id
    FROM payment_checkout_attempts WHERE id=? AND stripe_account_id=? AND livemode=? AND origin=?
      AND first_sent_at_ms IS NOT NULL AND accepted_at_ms<=first_sent_at_ms
      AND first_sent_at_ms<expires_at_ms AND offer_version<>''
      AND (offer_version<>'sandbox-2026-12-03-v1' OR transfer_version='sandbox-stripe-2026-12-03-v1')`)
    .bind(id, scope.accountId, Number(scope.livemode), scope.config.appOrigin)
    .first<AttemptEvidence>();
}

export async function matchesCheckoutSubscription(
  scope: CheckoutScope,
  subscription: Stripe.Subscription,
  attempt: AttemptEvidence,
  allowOtherOwnedCustomer = false,
) {
  const [item] = subscription.items.data;
  const customer = stripeObjectId(subscription.customer);
  const { tb_attempt, tb_offer_version, tb_ref } = subscription.metadata;
  if (
    subscription.livemode !== scope.livemode ||
    !customer ||
    !(tb_attempt || tb_offer_version
      ? tb_attempt === attempt.id && tb_offer_version === attempt.offer_version
      : true) ||
    tb_ref !== attempt.correlator ||
    (attempt.customer_id !== null && attempt.customer_id !== customer) ||
    attempt.confirmation_hash.length !== 64 ||
    subscription.items.has_more ||
    subscription.items.data.length !== 1 ||
    item?.quantity !== 1 ||
    item?.price.id !== attempt.price_id ||
    (await createPaymentCorrelator(scope.config.correlationSecret)(attempt.account_id)) !==
      attempt.correlator
  )
    return false;
  return !(await scope.db
    .prepare(`SELECT 1 FROM payment_accounts WHERE
    (stripe_customer_id=?1 AND account_id<>?2) OR (account_id=?2 AND (correlator<>?3 OR (stripe_customer_id IS NOT NULL AND stripe_customer_id<>?1 AND ?4=0))) LIMIT 1`)
    .bind(customer, attempt.account_id, attempt.correlator, Number(allowOtherOwnedCustomer))
    .first());
}
