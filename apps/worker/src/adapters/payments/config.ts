type PaymentEnv = {
  APP_ORIGIN: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  PAYMENT_CORRELATION_SECRET?: string;
  STRIPE_PRICE_ID?: string;
};

export function paymentConfig(env: PaymentEnv) {
  const {
    STRIPE_SECRET_KEY: secretKey,
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    PAYMENT_CORRELATION_SECRET: correlationSecret,
    STRIPE_PRICE_ID: priceId,
  } = env;
  if (!secretKey || !webhookSecret || !correlationSecret || !priceId) return null;
  const livemode = env.APP_ORIGIN === "https://tetraboard.net";
  const keyPattern = livemode ? /^(sk|rk)_live_.+/ : /^(sk|rk)_test_.+/;
  return keyPattern.test(secretKey)
    ? { secretKey, webhookSecret, correlationSecret, priceId, livemode }
    : null;
}

export type PaymentConfig = NonNullable<ReturnType<typeof paymentConfig>>;
