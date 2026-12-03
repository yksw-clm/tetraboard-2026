type PaymentEnv = {
  APP_ORIGIN: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  PAYMENT_CORRELATION_SECRET?: string;
  STRIPE_PRICE_ID?: string;
};

export function stripeAccountConfig(env: PaymentEnv) {
  const { STRIPE_SECRET_KEY: secretKey, STRIPE_PRICE_ID: priceId } = env;
  if (!secretKey || !priceId || !env.PAYMENT_CORRELATION_SECRET) return null;
  const livemode = env.APP_ORIGIN === "https://tetraboard.net";
  const keyPattern = livemode ? /^(sk|rk)_live_.+/ : /^(sk|rk)_test_.+/;
  return keyPattern.test(secretKey) ? { secretKey, priceId, livemode } : null;
}

export function paymentConfig(env: PaymentEnv) {
  const stripe = stripeAccountConfig(env);
  const { STRIPE_WEBHOOK_SECRET: webhookSecret, PAYMENT_CORRELATION_SECRET: correlationSecret } =
    env;
  return stripe && webhookSecret && correlationSecret
    ? { ...stripe, webhookSecret, correlationSecret, appOrigin: env.APP_ORIGIN }
    : null;
}

export type StripeAccountConfig = NonNullable<ReturnType<typeof stripeAccountConfig>>;
export type PaymentConfig = NonNullable<ReturnType<typeof paymentConfig>>;
