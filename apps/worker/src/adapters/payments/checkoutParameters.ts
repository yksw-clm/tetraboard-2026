import {
  stripeCheckoutLine,
  stripeModeResource,
  stripePage,
  stripeReadResponse,
} from "./stripeReads";
import type { CheckoutAttempt } from "./checkoutStore";
import type Stripe from "stripe";
import type { SupporterConnection } from "./supporterAccess";

export function checkoutParams(
  origin: string,
  price: string,
  correlator: string,
  id: string,
  customer: string | null,
  expiresAtMs: number,
  checkoutText: string,
  offerVersion: string,
): Stripe.Checkout.SessionCreateParams {
  return {
    mode: "subscription",
    ui_mode: "hosted_page",
    allowed_payment_method_types: ["card"],
    line_items: [{ price, quantity: 1 }],
    currency: "jpy",
    locale: "ja",
    adaptive_pricing: { enabled: false },
    automatic_tax: { enabled: false },
    allow_promotion_codes: false,
    payment_method_collection: "always",
    success_url: `${origin}/account?supporter=return`,
    cancel_url: `${origin}/account?supporter=cancel`,
    customer: customer ?? undefined,
    client_reference_id: correlator,
    metadata: { tb_attempt: id },
    subscription_data: {
      metadata: { tb_ref: correlator, tb_attempt: id, tb_offer_version: offerVersion },
    },
    expires_at: expiresAtMs / 1000,
    consent_collection: { terms_of_service: "required" },
    custom_text: {
      submit: { message: checkoutText },
      terms_of_service_acceptance: {
        message: `[利用規約](${origin}/terms)に同意し、[プライバシーポリシー](${origin}/privacy)と[特定商取引法に基づく表記](${origin}/commerce-disclosure)を確認しました。`,
      },
    },
  };
}

export async function priceIsValid(connection: SupporterConnection) {
  const price = stripeReadResponse(
    await connection.stripe.prices.retrieve(connection.config.priceId, { expand: ["product"] }),
    stripeModeResource,
  );
  return (
    price.id === connection.config.priceId &&
    price.livemode === connection.livemode &&
    price.active &&
    price.currency === "jpy" &&
    price.unit_amount === 480 &&
    price.type === "recurring" &&
    price.billing_scheme === "per_unit" &&
    price.recurring?.interval === "month" &&
    price.recurring.interval_count === 1 &&
    price.recurring.usage_type === "licensed" &&
    !price.recurring.trial_period_days &&
    !price.transform_quantity &&
    !price.custom_unit_amount &&
    (price.tax_behavior === "inclusive" || price.tax_behavior === "unspecified") &&
    typeof price.product !== "string" &&
    !price.product.deleted &&
    price.product.active &&
    price.product.livemode === connection.livemode
  );
}

export async function checkoutLinePrice(
  connection: SupporterConnection,
  stripeSession: Stripe.Checkout.Session,
  attempt: CheckoutAttempt | null,
  withdrawal?: { knownPrice: string | null; options: Stripe.RequestOptions },
) {
  const { stripe } = connection;
  const { status } = stripeSession;
  const items = stripeReadResponse(
    await stripe.checkout.sessions.listLineItems(
      stripeSession.id,
      { limit: 2 },
      withdrawal?.options,
    ),
    stripePage(stripeCheckoutLine),
  );
  const [item] = items.data;
  const priceId = item?.price?.id ?? null;
  const priceMatches =
    !items.has_more &&
    items.data.length === 1 &&
    item?.quantity === 1 &&
    priceId === (attempt?.price_id ?? withdrawal?.knownPrice ?? connection.config.priceId) &&
    (withdrawal ||
      status !== "open" ||
      !attempt ||
      (stripeSession.currency === "jpy" &&
        stripeSession.amount_total === 480 &&
        stripeSession.payment_method_types.length === 1 &&
        stripeSession.payment_method_types[0] === "card"));
  return { priceId, priceMatches: Boolean(priceMatches) };
}
