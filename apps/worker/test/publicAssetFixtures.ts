import { env } from "cloudflare:workers";
import { gameIds, gameCatalog } from "@tetraboard/protocol/games";
import { visitContract } from "@tetraboard/protocol/visits";
import { formationCatalog } from "@tetraboard/four-shogi/formation-catalog";
import type { AuthEnv } from "../src/adapters/account/auth";
import worker from "../src/worker";

export const visitMetaTag = `<meta name="${visitContract.meta.name}" content="${visitContract.meta.content}">`;

function page(body: string, robots = "index,follow") {
  return {
    body: `<html><head><meta name="robots" content="${robots}"></head><body>${body}</body></html>`,
    type: "text/html; charset=utf-8",
  };
}

export const files: Record<string, { body: string; type: string }> = {
  ...Object.fromEntries(
    gameIds.map((game) => [
      `/games/${game}/index.html`,
      page(`<h1>${gameCatalog[game].name}</h1>`),
    ]),
  ),
  "/games/four-shogi/rules/index.html": page("<h1>四人将棋のルール</h1>"),
  "/how-to-play/index.html": page("<h1>TetraBoardの使い方</h1>"),
  "/app.html": {
    body: '<html><head><title>TetraBoard</title><meta property="og:site_name" content="TetraBoard"><meta name="robots" content="noindex,follow"></head><body><div id="root"></div></body></html>',
    type: "text/html; charset=utf-8",
  },
  "/index.html": {
    body: '<html><head><title>TetraBoard</title><meta name="robots" content="noindex,follow"></head><body><div id="root"></div></body></html>',
    type: "text/html; charset=utf-8",
  },
  "/404.html": page(
    '<h1>ページが見つかりません。</h1><a href="/games/four-shogi">四人将棋</a><a href="/games/four-reversi">四人リバーシ</a>',
    "noindex,follow",
  ),
  "/robots.txt": {
    body: "User-agent: *\nAllow: /\nSitemap: https://tetraboard.net/sitemap.xml",
    type: "text/plain; charset=utf-8",
  },
  "/sitemap.xml": {
    body: `<urlset>${["/", ...gameIds.map((game) => gameCatalog[game].lobbyPath)]
      .map(
        (path) =>
          `<url><loc>https://tetraboard.net${path}</loc><lastmod>2026-11-21</lastmod></url>`,
      )
      .join(
        "",
      )}<url><loc>https://tetraboard.net/games/four-shogi/rules</loc><lastmod>2026-11-21</lastmod></url><url><loc>https://tetraboard.net/how-to-play</loc><lastmod>2026-11-24</lastmod></url></urlset>`,
    type: "application/xml",
  },
  "/assets/app.js": { body: "export {};", type: "application/javascript" },
  "/assets/brand/tetraboard-favicon.svg": { body: "favicon SVG", type: "image/svg+xml" },
  "/favicon.ico": { body: "favicon ICO", type: "image/vnd.microsoft.icon" },
  "/apple-touch-icon.png": { body: "apple-touch-icon PNG", type: "image/png" },
  ...Object.fromEntries(
    [...gameIds, "tetraboard"].map((game) => [
      `/assets/ogp/${game}.png`,
      { body: `share image: ${game}`, type: "image/png" },
    ]),
  ),
  ...Object.fromEntries(
    formationCatalog.map(({ id }) => [
      `/four-shogi/formations/${id}.jpg`,
      { body: `formation image: ${id}`, type: "image/jpeg" },
    ]),
  ),
};

export function assetFixture(
  bindings: Partial<AuthEnv> = {},
  executionContext: () => ExecutionContext = () => ({}) as ExecutionContext,
) {
  const calls: Request[] = [];
  const assets = {
    async fetch(request: Request) {
      calls.push(request);
      const file = files[new URL(request.url).pathname];
      if (!file) return new Response("asset missing", { status: 404 });
      const headers = {
        "Content-Type": file.type,
        ETag: '"fixture"',
        "Cache-Control": "public, max-age=0, must-revalidate",
      };
      if (request.headers.get("If-None-Match") === '"fixture"')
        return new Response(null, { status: 304, headers });
      return new Response(request.method === "HEAD" ? null : file.body, { headers });
    },
  } as Fetcher;
  const configured = {
    ...env,
    APP_ORIGIN: "https://tetraboard.net" as const,
    ASSETS: assets,
    ...bindings,
  };
  return {
    calls,
    fetch: (path: string, options?: RequestInit) =>
      worker.fetch(
        new Request(`${configured.APP_ORIGIN}${path}`, options),
        configured,
        executionContext(),
      ),
  };
}
