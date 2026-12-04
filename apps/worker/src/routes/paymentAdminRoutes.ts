import { restorationWriteBoundary } from "../adapters/payments/withdrawalStore";
import {
  queueWithdrawalReview,
  readWithdrawalReview,
  resolveWithdrawalReview,
} from "../adapters/payments/withdrawalReview";
import { reconcileSupporterWithdrawal } from "../adapters/payments/supporterWithdrawal";
import { readPurchaseReview, resolvePurchaseReview } from "../adapters/payments/purchaseReview";
import { cancellationScope } from "../adapters/payments/supporterContracts";
import { supporterWritesAvailable } from "../adapters/payments/supporterAccess";
import { connectSupporter } from "../adapters/payments/supporterAccess";
import { reconcileSupporterRecovery } from "../adapters/payments/supporterRecovery";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { adminIdentity } from "../admin/auth";
import { paymentConfig, stripeAccountConfig } from "../adapters/payments/config";
import { confirmMissingSubscription } from "../adapters/payments/confirmMissingSubscription";
import { readPendingPayments } from "../adapters/payments/paymentRecoveryStore";
import { readPaymentSummary } from "../adapters/payments/paymentStore";
import { createStripeClient } from "../adapters/payments/stripe";
import {
  checkStripeAccountBinding,
  createPaymentReconciler,
  readRecordedStripeAccount,
  recordStripeAccount,
} from "../adapters/payments/stripeAccountBinding";
import { readBoardJson } from "./boardInput";

const subscriptionId = z.string().regex(/^sub_[A-Za-z0-9_]{1,251}$/);
const pendingInput = z.strictObject({ after: subscriptionId.nullish() });
const reconciliationInput = pendingInput.extend({
  phase: z.enum(["stripe", "known"]).default("stripe"),
});
const missingInput = z.strictObject({ subscriptionId, confirm: z.literal(true) });

const stripeAccountInput = z.strictObject({
  accountId: z.string().regex(/^acct_[A-Za-z0-9]{1,250}$/),
  confirm: z.literal(true),
});

type PaymentAdminEnv = { Bindings: Env; Variables: { reviewerId: string } };
export const paymentAdminRoutes = new Hono<PaymentAdminEnv>();

paymentAdminRoutes.onError((_error, c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ message: "決済を照合できませんでした。" }, 503);
});

paymentAdminRoutes.use("/admin/payments/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json({ message: "操作元を確認できません。" }, 403);
  const identity = await adminIdentity(c.req.raw, c.env);
  if (identity.status !== 200) return c.json(identity.error, identity.status);
  c.set("reviewerId", identity.user.id);
  if (
    c.req.query("after") !== undefined ||
    c.req.query("offset") !== undefined ||
    c.req.query("subscriptionId") !== undefined ||
    c.req.query("accountId") !== undefined
  )
    return invalidInput(c);
  await next();
});

function readPaymentAdminBody(request: Request) {
  return request.body ? readBoardJson(request, 4096) : {};
}

function invalidInput(c: Context<PaymentAdminEnv>) {
  return c.json({ message: "照合の入力が正しくありません。" }, 400);
}

function setupInProgress(c: Context<PaymentAdminEnv>) {
  return c.json({ message: "Stripe アカウントを設定中です。" }, 409);
}

function uninitialized(c: Context<PaymentAdminEnv>) {
  return c.json({ message: "Stripe アカウントの記録を確認できませんでした。" }, 409);
}

paymentAdminRoutes.post("/admin/payments/stripe-account", async (c) => {
  const setupId = c.env.PAYMENT_ACCOUNT_SETUP_ID;
  if (!setupId) return c.json({ message: "Stripe アカウントの初回登録は無効です。" }, 409);
  const config = stripeAccountConfig(c.env);
  if (!config) return c.notFound();
  const input = stripeAccountInput.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  if (
    input.data.accountId !== setupId ||
    !(await recordStripeAccount(c.env.APP_DB, config, setupId))
  )
    return c.json({ message: "Stripe アカウントを記録できませんでした。" }, 409);
  return c.json({ recorded: true });
});

paymentAdminRoutes.post("/admin/payments/reconcile", async (c) => {
  if (c.env.PAYMENT_ACCOUNT_SETUP_ID) return setupInProgress(c);
  const config = paymentConfig(c.env);
  if (!config) return c.notFound();
  if (!(await readRecordedStripeAccount(c.env.APP_DB, config.livemode))) return uninitialized(c);
  const input = reconciliationInput.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  const stripe = createStripeClient(config.secretKey);
  const binding = await checkStripeAccountBinding(c.env.APP_DB, config, stripe);
  if (binding.status !== "matched")
    return binding.status === "mismatch"
      ? c.json({ message: "Stripe の接続先が決済の記録と一致しません。" }, 409)
      : c.json({ message: "Stripe の接続先を確認できませんでした。" }, 503);

  const result = await createPaymentReconciler(binding).reconcileAllPayments({
    phase: input.data.phase,
    after: input.data.after ?? null,
  });
  const summary = await readPaymentSummary(c.env.APP_DB);
  return c.json({ ...result, summary });
});

paymentAdminRoutes.post("/admin/payments/pending", async (c) => {
  if (c.env.PAYMENT_ACCOUNT_SETUP_ID) return setupInProgress(c);
  const config = paymentConfig(c.env);
  if (!config) return c.notFound();
  if (!(await readRecordedStripeAccount(c.env.APP_DB, config.livemode))) return uninitialized(c);
  const input = pendingInput.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  return c.json(await readPendingPayments(c.env.APP_DB, input.data.after ?? null));
});

paymentAdminRoutes.post("/admin/payments/subscriptions/missing", async (c) => {
  if (c.env.PAYMENT_ACCOUNT_SETUP_ID) return setupInProgress(c);
  const config = paymentConfig(c.env);
  if (!config) return c.notFound();
  const input = missingInput.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  const confirmed = await confirmMissingSubscription(
    c.env.APP_DB,
    config,
    input.data.subscriptionId,
  );
  if (!confirmed) return c.json({ message: "契約の消失を確認できませんでした。" }, 409);
  return c.json({ confirmed: true });
});

const checkoutRecoveryInput = z.strictObject({
  start: z.literal(true).optional(),
  expireOpen: z.boolean().optional(),
  delta: z.boolean().optional(),
  purpose: z.enum(["restore", "retire"]).optional(),
});

paymentAdminRoutes.post("/admin/payments/checkout/reconcile", async (c) => {
  if (c.env.PAYMENT_ACCOUNT_SETUP_ID) return setupInProgress(c);
  const input = checkoutRecoveryInput.safeParse(await readPaymentAdminBody(c.req.raw));
  if (
    !input.success ||
    (!input.data.start &&
      (input.data.expireOpen !== undefined ||
        input.data.delta !== undefined ||
        input.data.purpose !== undefined))
  )
    return invalidInput(c);
  const connection = await connectSupporter(c.env);
  if (!connection) return uninitialized(c);
  const result = await reconcileSupporterRecovery(connection, input.data);
  return result ? c.json(result) : c.json({ message: "決済復元の状態を確認してください。" }, 409);
});

const reviewAccountId = z.string().min(1).max(200);
const purchaseReviewLookup = z.strictObject({
  accountId: reviewAccountId,
  after: z.int().nonnegative().default(0),
});
const purchaseReviewResolution = z.strictObject({
  accountId: reviewAccountId,
  generation: z.int().positive(),
  confirm: z.literal(true),
});

paymentAdminRoutes.post("/admin/payments/purchase-review", async (c) => {
  const scope = await cancellationScope(c.env);
  if (!scope) return uninitialized(c);
  const input = purchaseReviewLookup.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  return c.json(await readPurchaseReview(scope, input.data.accountId, input.data.after));
});

paymentAdminRoutes.post("/admin/payments/purchase-review/resolve", async (c) => {
  const scope = await cancellationScope(c.env);
  if (!scope || !(await supporterWritesAvailable(c.env))) return uninitialized(c);
  const input = purchaseReviewResolution.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  const { accountId, generation } = input.data;
  const resolved = await resolvePurchaseReview(scope, accountId, generation, c.get("reviewerId"));
  return resolved ? c.json({ resolved: true, generation }) : c.json({ resolved: false }, 409);
});

const withdrawalReviewLookup = z.strictObject({
  accountId: reviewAccountId,
  after: z.string().max(280).default(""),
});
const withdrawalReconciliation = z.strictObject({
  accountId: reviewAccountId,
  requestedAtMs: z.int().positive(),
  generation: z.int().positive(),
  confirm: z.literal(true),
});
const withdrawalReviewResolution = withdrawalReconciliation.extend({
  paymentId: z.string().regex(/^inpay_[A-Za-z0-9_]{1,249}$/),
  chargeId: z.string().regex(/^ch_[A-Za-z0-9_]{1,252}$/),
  paidAtMs: z.int().positive(),
  captureNotBeforeMs: z.int().positive(),
  amount: z.int().positive(),
  currency: z.string().regex(/^[a-z]{3}$/),
  decision: z.enum(["before", "after", "unknown"]),
  evidenceRef: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_:#./-]{0,199}$/),
});

paymentAdminRoutes.post("/admin/payments/withdrawals", async (c) => {
  const input = withdrawalReviewLookup.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  const connection = await connectSupporter(c.env);
  if (!connection) return uninitialized(c);
  const review = await readWithdrawalReview(connection, input.data.accountId, input.data.after);
  return review ? c.json(review) : c.notFound();
});

paymentAdminRoutes.post("/admin/payments/withdrawals/resolve", async (c) => {
  const input = withdrawalReviewResolution.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  const connection = await connectSupporter(c.env);
  if (!connection) return uninitialized(c);
  const resolved = await resolveWithdrawalReview(connection, input.data, c.get("reviewerId"));
  if (!resolved) return c.json({ resolved: false }, 409);
  const restoring = await connection.db
    .prepare(`SELECT 1 WHERE ${restorationWriteBoundary(connection)}`)
    .first();
  c.executionCtx.waitUntil(
    reconcileSupporterWithdrawal(connection, input.data.accountId, restoring ? "restore" : "open"),
  );
  return c.json({ resolved: true }, 202);
});

paymentAdminRoutes.post("/admin/payments/withdrawals/reconcile", async (c) => {
  const input = withdrawalReconciliation.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  const connection = await connectSupporter(c.env);
  if (!connection) return uninitialized(c);
  const purpose = await queueWithdrawalReview(connection, input.data);
  if (!purpose) return c.json({ queued: false }, 409);
  c.executionCtx.waitUntil(reconcileSupporterWithdrawal(connection, input.data.accountId, purpose));
  return c.json({ queued: true }, 202);
});
