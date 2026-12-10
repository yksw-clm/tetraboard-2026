import { dailyPuzzleDate, dailyPuzzleGameIds } from "@tetraboard/daily-puzzle";
import {
  dailyPuzzleImportInputSchema,
  dailyPuzzleImportResponseSchema,
  dailyPuzzleNumberSchema,
  dailyPuzzleRecordSchema,
  dailyPuzzleResponseSchema,
  dailyPuzzleResultInputSchema,
} from "@tetraboard/protocol";
import { Hono } from "hono";
import { registeredIdentity } from "../adapters/account/auth";
import {
  dailyPuzzleExists,
  readDailyPuzzleRecord,
  readDailyPuzzles,
  saveDailyPuzzleResults,
} from "../adapters/dailyPuzzle/dailyPuzzles";

type DailyPuzzleBindings = { Bindings: Env; Variables: { accountId: string } };

export const dailyPuzzleRoutes = new Hono<DailyPuzzleBindings>();
dailyPuzzleRoutes.use("/daily-puzzles/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (c.env.DAILY_PUZZLE_ENABLED !== "true") return c.notFound();
  await next();
});

dailyPuzzleRoutes.onError((_error, c) => {
  console.error("Daily puzzle request failed");
  return c.json({ message: "今日のパズルを処理できませんでした。" }, 503);
});

function parseNumber(value: string) {
  return dailyPuzzleNumberSchema.safeParse(/^\d+$/.test(value) ? Number(value) : NaN);
}

dailyPuzzleRoutes.get("/daily-puzzles/:number", async (c) => {
  const param = c.req.param("number");
  const number = param === "today" ? undefined : parseNumber(param);
  if (number && !number.success) return c.notFound();
  const today = dailyPuzzleDate(Date.now());
  const day = await readDailyPuzzles(c.env.APP_DB, today, number?.data);
  if (!day) return c.notFound();
  const account = await registeredIdentity(c.req.raw, c.env);
  const record = account
    ? await readDailyPuzzleRecord(c.env.APP_DB, account.id, today, day.number)
    : null;
  return c.json(dailyPuzzleResponseSchema.parse({ ...day, record }));
});

for (const path of ["/daily-puzzles/results/import", "/daily-puzzles/:number/results"]) {
  dailyPuzzleRoutes.use(path, async (c, next) => {
    if (c.req.method !== "POST") return next();
    if (c.req.header("Origin") !== c.env.APP_ORIGIN)
      return c.json({ message: "操作元を確認できません。" }, 403);
    const account = await registeredIdentity(c.req.raw, c.env);
    if (!account) return c.json({ message: "ログインしてください。" }, 401);
    c.set("accountId", account.id);
    await next();
  });
}

dailyPuzzleRoutes.post("/daily-puzzles/:number/results", async (c) => {
  const nowMs = Date.now();
  const number = parseNumber(c.req.param("number"));
  if (!number.success) return c.notFound();
  const input = dailyPuzzleResultInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ message: "結果の指定が正しくありません。" }, 400);
  if (!dailyPuzzleGameIds.includes(input.data.game)) return c.notFound();
  const today = dailyPuzzleDate(nowMs);
  const db = c.env.APP_DB;
  if (!(await dailyPuzzleExists(db, today, number.data, input.data.game))) return c.notFound();
  const accountId = c.get("accountId");
  await saveDailyPuzzleResults(
    db,
    accountId,
    [{ ...input.data, number: number.data, finishedAtMs: nowMs }],
    nowMs,
    today,
  );
  const record = await readDailyPuzzleRecord(db, accountId, today, number.data);
  return c.json(dailyPuzzleRecordSchema.parse(record));
});

dailyPuzzleRoutes.post("/daily-puzzles/results/import", async (c) => {
  const nowMs = Date.now();
  const input = dailyPuzzleImportInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ message: "引き継ぐ結果の指定が正しくありません。" }, 400);
  const today = dailyPuzzleDate(nowMs);
  const db = c.env.APP_DB;
  const accountId = c.get("accountId");
  await saveDailyPuzzleResults(db, accountId, input.data.results, nowMs, today);
  const record = await readDailyPuzzleRecord(db, accountId, today);
  return c.json(dailyPuzzleImportResponseSchema.parse({ record }));
});
