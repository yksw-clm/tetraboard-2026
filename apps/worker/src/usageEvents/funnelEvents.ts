import { Hono } from "hono";
import { dailyPuzzleGameIds } from "@tetraboard/daily-puzzle/schedule";
import { funnelEventContract } from "@tetraboard/protocol/funnel-events";
import { funnelEventInputSchema } from "@tetraboard/protocol/funnel-event-schema";
import { browserIdFromRequest } from "./browserId";
import { readBody } from "./readBody";
import { isBrowserUserAgent } from "@tetraboard/protocol/visit-html";
import { createUsageEventWriter } from "./writer";

// 訪問の開始と同じく、セッションを読まずにブラウザIDだけで記録します。
export const funnelEventRoutes = new Hono<{ Bindings: Env }>();
funnelEventRoutes.on(funnelEventContract.method, funnelEventContract.path, async (c) => {
  c.header("Cache-Control", "no-store");
  if (c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json({ message: "操作元を確認できません。" }, 403);
  const input = funnelEventInputSchema.safeParse(
    await readBody(c.req.raw, funnelEventContract.maxBodyBytes),
  );
  if (!input.success) return c.body(null, 400);
  const event = input.data;
  if (event.name === "daily_puzzle_completed" && event.clearedCount > dailyPuzzleGameIds.length)
    return c.body(null, 400);
  if (event.name === "daily_puzzle_started" && !dailyPuzzleGameIds.includes(event.game))
    return c.body(null, 400);

  const browserId = browserIdFromRequest(c.req.raw);
  if (!isBrowserUserAgent(c.req.raw.headers.get("User-Agent")) || !browserId)
    return c.body(null, 204);

  createUsageEventWriter(c.env.USAGE_EVENTS).write({
    ...event,
    isTest: false,
    browserId,
    accountId: "",
  });
  return c.body(null, 204);
});

export function writeGuestCreated(request: Request, env: Env, accountId: string): void {
  // 作られたばかりのゲストはテストのアカウントになりません。
  createUsageEventWriter(env.USAGE_EVENTS).write({
    name: "guest_created",
    isTest: false,
    browserId: browserIdFromRequest(request),
    accountId,
  });
}
