import { dailyPuzzleDate, type DailyPuzzle } from "@tetraboard/daily-puzzle";
import { readDailyShogiPuzzle } from "../adapters/dailyPuzzle/dailyPuzzles";
import { composeDailyPuzzlePng } from "./compose";

const version = "3";
const files = ["base", "numbers", "small-numbers", "pieces"];
export function cacheDailyImage(
  cache: Cache | undefined,
  key: Request,
  response: Response,
  context?: ExecutionContext,
): void {
  if (!cache || !context) return;
  try {
    const pending = cache.put(key, response.clone()).catch(() => {});
    context.waitUntil(pending);
  } catch {
    // キャッシュの障害は生成済み画像の配信を妨げません。
  }
}

export async function serveDailyImage(
  request: Request,
  assets: Fetcher,
  env: Env,
  number: number,
  context?: ExecutionContext,
): Promise<Response | null> {
  if (env.DAILY_PUZZLE_ENABLED !== "true" || !Number.isSafeInteger(number) || number < 1)
    return null;
  const cacheUrl = new URL(request.url);
  cacheUrl.search = "";
  cacheUrl.searchParams.set("v", version);
  const key = new Request(cacheUrl, { method: "GET" });
  let cache: Cache | undefined;
  try {
    cache = caches.default;
  } catch {
    /* Cache API is optional in tests. */
  }
  try {
    let cached: Response | undefined;
    try {
      cached = await cache?.match(key);
    } catch {
      /* Generate when the cache is unavailable. */
    }
    if (cached) return request.method === "HEAD" ? new Response(null, cached) : cached;
    const row = await readDailyShogiPuzzle(env.APP_DB, dailyPuzzleDate(Date.now()), number);
    if (!row) return null;
    const puzzle = JSON.parse(row.puzzle_json) as DailyPuzzle<"shogi">;
    const images = await Promise.all(
      files.map(async (name) => {
        const response = await assets.fetch(
          new Request(new URL(`/assets/ogp/daily/${name}.png`, request.url)),
        );
        if (!response.ok) throw new Error("Missing image asset");
        return new Uint8Array(await response.arrayBuffer());
      }),
    );
    const image = await composeDailyPuzzlePng(images, number, puzzle);
    const response = new Response(image as Uint8Array<ArrayBuffer>, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400",
        "X-Robots-Tag": "noindex",
      },
    });
    cacheDailyImage(cache, key, response, context);
    return request.method === "HEAD" ? new Response(null, response) : response;
  } catch (error) {
    console.error(
      "Daily puzzle image unavailable",
      error instanceof Error ? error.name : "UnknownError",
    );
    return Response.redirect(new URL("/assets/ogp/shogi.png", env.APP_ORIGIN).href, 302);
  }
}
