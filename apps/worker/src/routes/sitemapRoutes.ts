import { sitemapPostsSchema, sitemapTournamentsSchema } from "@tetraboard/protocol/sitemap";
import { Hono } from "hono";
import { D1BoardReader } from "../adapters/community/boardReads";
import { publicTournamentPages } from "../adapters/tournament/store";
import { readWithinDeadline } from "../htmlAssets";

export const sitemapRoutes = new Hono<{ Bindings: Env }>();

sitemapRoutes.use("/sitemap/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

const unavailable = { message: "サイトマップを取得できませんでした。" };

sitemapRoutes.get("/sitemap/tournaments", async (c) => {
  const tournaments = await readWithinDeadline(
    () => publicTournamentPages(c.env.APP_DB),
    "Published tournament data unavailable",
  );
  const result = sitemapTournamentsSchema.safeParse({ tournaments });
  return result.success ? c.json(result.data) : c.json(unavailable, 503);
});

sitemapRoutes.get("/sitemap/posts", async (c) => {
  const posts = await readWithinDeadline(
    () => new D1BoardReader(c.env.APP_DB).sitemapPosts(true),
    "Published board sitemap unavailable",
  );
  const result = sitemapPostsSchema.safeParse({ posts });
  return result.success ? c.json(result.data) : c.json(unavailable, 503);
});
