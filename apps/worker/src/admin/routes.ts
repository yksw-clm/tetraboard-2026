import { Hono } from "hono";
import { type StoredProfile } from "../adapters/account/auth";
import { adminIdentity, type AdminEnv } from "./auth";
import {
  adminUsersContract,
  dailyPuzzleStockResponseSchema,
  kpiQuerySchema,
  kpiReportSchema,
} from "@tetraboard/protocol";
import { readDailyPuzzleStock } from "../adapters/dailyPuzzle/dailyPuzzles";
import { readKpi } from "../kpi/report";
import { readAdminUsers } from "./users";
import { avatarFramesHeader } from "@tetraboard/protocol";
import { tryPublicAvatarFrames } from "../adapters/payments/supporterAvatarFrame";
const usersPath = adminUsersContract.path.slice("/api".length);
const dailyPuzzleStockPath = "/admin/daily-puzzles/stock";
export const adminRoutes = new Hono<{ Bindings: AdminEnv; Variables: { admin: StoredProfile } }>();
for (const path of ["/admin/session", "/admin/kpi", usersPath, dailyPuzzleStockPath]) {
  adminRoutes.use(path, async (c, next) => {
    c.header("Cache-Control", "no-store");
    const result = await adminIdentity(c.req.raw, c.env);
    if (result.status !== 200) return c.json(result.error, result.status);
    c.set("admin", result.user);
    await next();
  });
}
adminRoutes.onError((_error, c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ message: "取得できません。時間をおいて再試行してください。" }, 503);
});
adminRoutes.get("/admin/session", (c) => {
  const user = c.get("admin");
  return c.json({ name: user.name, username: user.username });
});
adminRoutes.get("/admin/kpi", async (c) => {
  const query = kpiQuerySchema.safeParse(c.req.query());
  if (!query.success) return c.json({ message: "期間の指定が正しくありません（最大92日）。" }, 400);
  return c.json(kpiReportSchema.parse(await readKpi(c.env, query.data)));
});
adminRoutes.get(dailyPuzzleStockPath, async (c) => {
  return c.json(
    dailyPuzzleStockResponseSchema.parse(await readDailyPuzzleStock(c.env, Date.now())),
  );
});
adminRoutes.get(usersPath, async (c) => {
  const query = adminUsersContract.query.safeParse(c.req.query());
  if (!query.success || Object.values(c.req.queries()).some((values) => values.length > 1))
    return c.json({ message: "ユーザー一覧の取得条件が正しくありません。" }, 400);
  const readFrames =
    c.req.header(avatarFramesHeader) === "1"
      ? (ids: readonly string[]) => tryPublicAvatarFrames(c.env, ids)
      : undefined;
  return c.json(
    adminUsersContract.response.parse(await readAdminUsers(c.env.APP_DB, query.data, readFrames)),
  );
});
