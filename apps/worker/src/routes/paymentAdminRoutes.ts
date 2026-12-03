import { reconcileAllPayments } from "@tetraboard/context-payments";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { adminIdentity } from "../admin/auth";
import { paymentConfig, type PaymentConfig } from "../adapters/payments/config";
import { confirmMissingSubscription } from "../adapters/payments/confirmMissingSubscription";
import { readPendingPayments } from "../adapters/payments/paymentRecoveryStore";
import { readPaymentSummary } from "../adapters/payments/paymentStore";
import { paymentReconciliation } from "../adapters/payments/reconciliation";
import { readBoardJson } from "./boardInput";

const subscriptionId = z.string().regex(/^sub_[A-Za-z0-9_]{1,251}$/);
const pendingInput = z.strictObject({ after: subscriptionId.nullish() });
const reconciliationInput = pendingInput.extend({
  phase: z.enum(["stripe", "known"]).default("stripe"),
});
const missingInput = z.strictObject({ subscriptionId, confirm: z.literal(true) });

type PaymentAdminEnv = { Bindings: Env; Variables: { paymentConfig: PaymentConfig } };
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
  const config = paymentConfig(c.env);
  if (!config) return c.notFound();
  if (
    c.req.query("after") !== undefined ||
    c.req.query("offset") !== undefined ||
    c.req.query("subscriptionId") !== undefined
  )
    return invalidInput(c);
  c.set("paymentConfig", config);
  await next();
});

function readPaymentAdminBody(request: Request) {
  return request.body ? readBoardJson(request, 4096) : {};
}

function invalidInput(c: Context<PaymentAdminEnv>) {
  return c.json({ message: "照合の入力が正しくありません。" }, 400);
}

paymentAdminRoutes.post("/admin/payments/reconcile", async (c) => {
  const input = reconciliationInput.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  const result = await reconcileAllPayments(
    paymentReconciliation(c.env.APP_DB, c.get("paymentConfig")),
    { phase: input.data.phase, after: input.data.after ?? null },
  );
  const summary = await readPaymentSummary(c.env.APP_DB);
  return c.json({ ...result, summary });
});

paymentAdminRoutes.post("/admin/payments/pending", async (c) => {
  const input = pendingInput.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  return c.json(await readPendingPayments(c.env.APP_DB, input.data.after ?? null));
});

paymentAdminRoutes.post("/admin/payments/subscriptions/missing", async (c) => {
  const input = missingInput.safeParse(await readPaymentAdminBody(c.req.raw));
  if (!input.success) return invalidInput(c);
  const confirmed = await confirmMissingSubscription(
    c.env.APP_DB,
    c.get("paymentConfig"),
    input.data.subscriptionId,
  );
  if (!confirmed) return c.json({ message: "契約の消失を確認できませんでした。" }, 409);
  return c.json({ confirmed: true });
});
