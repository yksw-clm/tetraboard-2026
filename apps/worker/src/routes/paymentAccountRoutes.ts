import { supporterMembership } from "@tetraboard/context-payments";
import { Hono } from "hono";
import { accountIdentity } from "../adapters/account/auth";
import { paymentConfig } from "../adapters/payments/config";
import { readD1SupporterMemberships } from "../adapters/payments/paymentMemberships";
import { readRecordedStripeAccount } from "../adapters/payments/stripeAccountBinding";

export const paymentAccountRoutes = new Hono<{ Bindings: Env }>();

paymentAccountRoutes.onError((_error, c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ message: "サポーターの状態を確認できませんでした。" }, 503);
});

paymentAccountRoutes.get("/account/supporter", async (c) => {
  c.header("Cache-Control", "no-store");
  const user = await accountIdentity(c.req.raw, c.env);
  if (!user) return c.json({ message: "ログインしてください。" }, 401);

  const now = Date.now();
  const config = paymentConfig(c.env);
  const membership =
    user.isAnonymous ||
    c.env.PAYMENT_ACCOUNT_SETUP_ID ||
    !config ||
    !(await readRecordedStripeAccount(c.env.APP_DB, config.livemode))
      ? supporterMembership([], false, now)
      : (await readD1SupporterMemberships(c.env.APP_DB, [user.id], now)).get(user.id)!;
  return c.json({
    active: membership.active,
    until: membership.until === null ? null : new Date(membership.until).toISOString(),
    cancelAtPeriodEnd: membership.cancelAtPeriodEnd,
    firstPaidAt:
      membership.firstPaidAt === null ? null : new Date(membership.firstPaidAt).toISOString(),
  });
});
