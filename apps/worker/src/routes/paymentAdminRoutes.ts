import { reconcileAllPayments } from "@tetraboard/context-payments";
import { Hono } from "hono";
import { z } from "zod";
import { adminIdentity } from "../admin/auth";
import { readPaymentSummary } from "../adapters/payments/paymentStore";
import { paymentConfig } from "../adapters/payments/config";
import { paymentReconciliation } from "../adapters/payments/reconciliation";
import { readBoardJson } from "./boardInput";

const reconciliationInput = z.strictObject({
  phase: z.enum(["stripe", "known"]).default("stripe"),
  after: z
    .string()
    .regex(/^sub_[A-Za-z0-9_]{1,251}$/)
    .nullish(),
});

export const paymentAdminRoutes = new Hono<{ Bindings: Env }>();

paymentAdminRoutes.onError((_error, c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ message: "決済を照合できませんでした。" }, 503);
});

paymentAdminRoutes.post("/admin/payments/reconcile", async (c) => {
  c.header("Cache-Control", "no-store");
  if (c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json({ message: "操作元を確認できません。" }, 403);
  const identity = await adminIdentity(c.req.raw, c.env);
  if (identity.status !== 200) return c.json(identity.error, identity.status);
  const config = paymentConfig(c.env);
  if (!config) return c.notFound();
  if (c.req.query("after") !== undefined || c.req.query("offset") !== undefined)
    return c.json({ message: "照合の開始位置が正しくありません。" }, 400);
  const request = c.req.raw;
  const input = reconciliationInput.safeParse(
    request.body ? await readBoardJson(request, 4096) : {},
  );
  if (!input.success) return c.json({ message: "照合の開始位置が正しくありません。" }, 400);
  const result = await reconcileAllPayments(paymentReconciliation(c.env.APP_DB, config), {
    phase: input.data.phase,
    after: input.data.after ?? null,
  });
  const summary = await readPaymentSummary(c.env.APP_DB);
  return c.json({ ...result, summary });
});
