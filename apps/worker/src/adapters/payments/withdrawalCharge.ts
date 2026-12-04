import { stripeObjectId, type ReconciliationBudget } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import { currencyCode, nonnegativeInteger, stripeModeResource } from "./stripeReads";
import type { WithdrawalStore } from "./withdrawalStore";

const paymentIntentId = /^pi_[A-Za-z0-9_]{1,252}$/;
export const chargeIdPattern = /^ch_[A-Za-z0-9_]{1,252}$/;

function stripeCharge(charge: Stripe.Charge) {
  return (
    stripeModeResource(charge) &&
    charge.object === "charge" &&
    ["failed", "pending", "succeeded"].includes(charge.status) &&
    nonnegativeInteger(charge.amount) &&
    nonnegativeInteger(charge.amount_captured) &&
    nonnegativeInteger(charge.amount_refunded) &&
    nonnegativeInteger(charge.created) &&
    currencyCode(charge.currency) &&
    typeof charge.captured === "boolean" &&
    typeof charge.paid === "boolean" &&
    typeof charge.disputed === "boolean" &&
    (charge.payment_intent === null || stripeObjectId(charge.payment_intent) !== null) &&
    (charge.customer === null || stripeObjectId(charge.customer) !== null)
  );
}

function stripeIntent(intent: Stripe.PaymentIntent) {
  return (
    stripeModeResource(intent) &&
    intent.object === "payment_intent" &&
    nonnegativeInteger(intent.amount_received) &&
    currencyCode(intent.currency) &&
    [
      "requires_payment_method",
      "requires_confirmation",
      "requires_action",
      "processing",
      "requires_capture",
      "canceled",
      "succeeded",
    ].includes(intent.status) &&
    (intent.latest_charge === null || stripeObjectId(intent.latest_charge) !== null) &&
    (intent.customer === null || stripeObjectId(intent.customer) !== null)
  );
}

export async function readWithdrawalIntent(
  store: WithdrawalStore,
  payment: Stripe.InvoicePayment,
  customer: string,
  budget: ReconciliationBudget,
) {
  const { stripe, livemode } = store.connection;
  const intentId =
    payment.payment.type === "payment_intent" && stripeObjectId(payment.payment.payment_intent);
  const intent =
    intentId && paymentIntentId.test(intentId)
      ? await budgetedStripeRequest(
          budget,
          (options) => stripe.paymentIntents.retrieve(intentId, {}, options),
          stripeIntent,
        )
      : null;
  if (
    intent &&
    (intent.id !== intentId ||
      intent.livemode !== livemode ||
      intent.currency !== payment.currency ||
      stripeObjectId(intent.customer) !== customer)
  )
    return false;
  return intent;
}

export async function readWithdrawalCharge(
  store: WithdrawalStore,
  chargeRef: string,
  payment: Stripe.InvoicePayment,
  proof: { amount: number; paidAt: number; customer: string; intentId: string | null },
  budget: ReconciliationBudget,
) {
  const { stripe, livemode } = store.connection;
  const { amount, paidAt, customer, intentId } = proof;
  const charge = await budgetedStripeRequest(
    budget,
    (options) => stripe.charges.retrieve(chargeRef, {}, options),
    stripeCharge,
  );
  if (
    charge.id !== chargeRef ||
    charge.livemode !== livemode ||
    charge.status !== "succeeded" ||
    !charge.captured ||
    !charge.paid ||
    charge.disputed ||
    charge.amount_captured !== amount ||
    charge.amount < amount ||
    charge.currency !== payment.currency ||
    charge.created > paidAt ||
    charge.payment_method_details?.type !== "card" ||
    stripeObjectId(charge.customer) !== customer ||
    stripeObjectId(charge.payment_intent) !== intentId
  )
    return null;
  return charge;
}
export async function rereadWithdrawalCharge(
  store: WithdrawalStore,
  charge: Stripe.Charge,
  budget: ReconciliationBudget,
) {
  const current = await budgetedStripeRequest(
    budget,
    (options) => store.connection.stripe.charges.retrieve(charge.id, {}, options),
    stripeCharge,
  );
  return current.id === charge.id &&
    current.livemode === charge.livemode &&
    current.currency === charge.currency &&
    current.amount_captured === charge.amount_captured &&
    current.captured &&
    current.paid &&
    current.status === "succeeded" &&
    !current.disputed &&
    stripeObjectId(current.customer) === stripeObjectId(charge.customer) &&
    stripeObjectId(current.payment_intent) === stripeObjectId(charge.payment_intent)
    ? current
    : null;
}
