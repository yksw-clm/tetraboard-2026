import { boardPostPath } from "@tetraboard/protocol/board-pages";
import { fourShogiRulesMetadata } from "@tetraboard/protocol/four-shogi-rules-metadata";
import { fourShogiRulesPath, gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { howToPlayMetadata, howToPlayPath } from "@tetraboard/protocol/how-to-play-metadata";
import { generalLobbyMetadata, lobbyMetadata } from "@tetraboard/protocol/lobby-metadata";
import { sitemapPostsSchema, sitemapTournamentsSchema } from "@tetraboard/protocol/sitemap";
import { tournamentDetailPath, tournamentListPath } from "@tetraboard/protocol/tournament-pages";
import { isProductionOrigin, productionOrigin } from "./site.ts";

type SitemapEnv = { APP_ORIGIN: string; API: { fetch(request: Request): Promise<Response> } };
const staticCache = "public, max-age=0, must-revalidate";
const xmlStart = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`;

function asset(
  method: string,
  origin: string,
  body: string,
  type: string,
  cache: string,
  status = 200,
) {
  const headers = new Headers({ "Content-Type": type, "Cache-Control": cache });
  if (origin === "https://dev.tetraboard.net") headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(method === "HEAD" ? null : body, { headers, status });
}

export function robots(method: string, origin: string) {
  const maps = isProductionOrigin(origin)
    ? `Sitemap: ${origin}/sitemap.xml\nSitemap: ${origin}/sitemap-posts.xml\n`
    : "";
  return asset(
    method,
    origin,
    `User-agent: *\nAllow: /\n${maps}`,
    "text/plain; charset=utf-8",
    staticCache,
  );
}

// パスは固定値と検証済みの整数だけで組み立てます。
function entry(path: string, modified: string | number | null) {
  const date =
    typeof modified === "number" ? new Date(modified).toISOString().slice(0, 10) : modified;
  return `<url><loc>${productionOrigin}${path}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}</url>`;
}

const fixedEntries = [
  entry("/", generalLobbyMetadata.lastModified),
  ...gameIds.map((game) => entry(gameCatalog[game].lobbyPath, lobbyMetadata[game].lastModified)),
  entry(fourShogiRulesPath, fourShogiRulesMetadata.lastModified),
  entry(howToPlayPath, howToPlayMetadata.lastModified),
].join("");

async function readSitemap(env: SitemapEnv, path: string): Promise<unknown> {
  try {
    const response = await env.API.fetch(new Request(new URL(path, env.APP_ORIGIN)));
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

export async function sitemap(method: string, env: SitemapEnv) {
  let entries = "";
  let cache = staticCache;
  if (isProductionOrigin(env.APP_ORIGIN)) {
    entries = fixedEntries;
    const result = sitemapTournamentsSchema.safeParse(
      await readSitemap(env, "/api/sitemap/tournaments"),
    );
    if (result.success) {
      cache = "no-store";
      const { tournaments } = result.data;
      const latest = tournaments.reduce<number | null>(
        (max, { lastModifiedAtMs }) =>
          max === null ? lastModifiedAtMs : Math.max(max, lastModifiedAtMs),
        null,
      );
      entries += entry(tournamentListPath, latest);
      entries += tournaments
        .map(({ id, lastModifiedAtMs }) => entry(tournamentDetailPath(id), lastModifiedAtMs))
        .join("");
    }
  }
  return asset(
    method,
    env.APP_ORIGIN,
    `${xmlStart}${entries}</urlset>\n`,
    "application/xml",
    cache,
  );
}

export async function postsSitemap(method: string, env: SitemapEnv) {
  // 移行中はほかの未定義 URL と同じ 404 ページを返します。
  if (!isProductionOrigin(env.APP_ORIGIN))
    return env.API.fetch(new Request(new URL("/404.html", env.APP_ORIGIN), { method }));
  const result = sitemapPostsSchema.safeParse(await readSitemap(env, "/api/sitemap/posts"));
  if (!result.success)
    return asset(
      method,
      env.APP_ORIGIN,
      "Service Unavailable",
      "text/plain; charset=utf-8",
      "no-store",
      503,
    );
  const entries = result.data.posts
    .map(({ publicNumber, lastModifiedAtMs }) =>
      entry(boardPostPath(publicNumber), lastModifiedAtMs),
    )
    .join("");
  return asset(
    method,
    env.APP_ORIGIN,
    `${xmlStart}${entries}</urlset>`,
    "application/xml; charset=utf-8",
    "no-store",
  );
}
