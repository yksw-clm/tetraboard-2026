import { expect, test } from "bun:test";
import { routeGroup } from "../src/lib/routeGroups.ts";
import { postsSitemap, robots, sitemap } from "../src/lib/server/sitemap.ts";

const origin = "https://tetraboard.net";
const staticCache = "public, max-age=0, must-revalidate";
const start =
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
const unavailable = {
  APP_ORIGIN: origin,
  API: { fetch: async () => new Response(null, { status: 503 }) },
};
const calls: string[] = [];
const production = {
  APP_ORIGIN: origin,
  API: {
    async fetch(request: Request) {
      calls.push(request.method + " " + request.url);
      if (request.url.endsWith("/tournaments"))
        return Response.json({
          tournaments: [
            { id: 3, lastModifiedAtMs: Date.UTC(2026, 11, 14) },
            { id: 2, lastModifiedAtMs: Date.UTC(2026, 11, 13) },
          ],
        });
      return Response.json({
        posts: [{ publicNumber: 7, lastModifiedAtMs: Date.UTC(2026, 11, 12) }],
      });
    },
  },
};

function check(response: Response, type: string, cache: string, status = 200) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Content-Type")).toBe(type);
  expect(response.headers.get("Cache-Control")).toBe(cache);
}

test("3 ルートは public に属し、本番の robots は両サイトマップを案内する", async () => {
  for (const path of ["/robots.txt", "/sitemap.xml", "/sitemap-posts.xml"])
    expect(routeGroup(path)).toBe("public");
  const response = robots("GET", origin);
  check(response, "text/plain; charset=utf-8", staticCache);
  expect(await response.text()).toBe(
    `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\nSitemap: ${origin}/sitemap-posts.xml\n`,
  );
});

test("大会の読み取り失敗時は固定9件だけ、成功時は一覧と詳細を順に続ける", async () => {
  const fallback = await sitemap("GET", unavailable);
  check(fallback, "application/xml", staticCache);
  const fixed = await fallback.text();
  expect(fixed.startsWith(start)).toBe(true);
  expect(
    [...fixed.matchAll(/<loc>(.*?)<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g)].map((m) => m[1]),
  ).toEqual(
    [
      "/",
      "/games/four-reversi",
      "/games/four-shogi",
      "/games/reversi",
      "/games/shogi",
      "/games/gomoku",
      "/games/four-gomoku",
      "/games/four-shogi/rules",
      "/how-to-play",
    ].map((path) => origin + path),
  );
  calls.length = 0;
  const response = await sitemap("GET", production);
  check(response, "application/xml", "no-store");
  expect(calls).toEqual([`GET ${origin}/api/sitemap/tournaments`]);
  const entries = `<url><loc>${origin}/tournaments</loc><lastmod>2026-12-14</lastmod></url><url><loc>${origin}/tournaments/3</loc><lastmod>2026-12-14</lastmod></url><url><loc>${origin}/tournaments/2</loc><lastmod>2026-12-13</lastmod></url>`;
  expect(await response.text()).toBe(fixed.replace("</urlset>\n", entries + "</urlset>\n"));
  const empty = await sitemap("GET", {
    APP_ORIGIN: origin,
    API: { fetch: async () => Response.json({ tournaments: [] }) },
  });
  expect(await empty.text()).toBe(
    fixed.replace("</urlset>", `<url><loc>${origin}/tournaments</loc></url></urlset>`),
  );
});

test("投稿は別のXMLに載せ、読み取れない場合は503を返す", async () => {
  calls.length = 0;
  const response = await postsSitemap("GET", production);
  check(response, "application/xml; charset=utf-8", "no-store");
  expect(calls).toEqual([`GET ${origin}/api/sitemap/posts`]);
  expect(await response.text()).toBe(
    `${start}<url><loc>${origin}/posts/7</loc><lastmod>2026-12-12</lastmod></url></urlset>`,
  );
  const failed = await postsSitemap("GET", unavailable);
  check(failed, "text/plain; charset=utf-8", "no-store", 503);
  expect(await failed.text()).toBe("Service Unavailable");
});

test("不正な応答や通信例外も読み取り失敗として扱う", async () => {
  for (const fetch of [
    async () => Response.json({ posts: [{}], tournaments: [{}] }),
    async () => {
      throw new Error();
    },
  ]) {
    const env = { APP_ORIGIN: origin, API: { fetch } };
    expect(await (await sitemap("GET", env)).text()).toBe(
      await (await sitemap("GET", unavailable)).text(),
    );
    expect((await postsSitemap("GET", env)).status).toBe(503);
  }
});

test("本番以外は検索対象を載せず、投稿には既存の404ページを返す", async () => {
  const APP_ORIGIN = "https://dev.tetraboard.net";
  const env = {
    APP_ORIGIN,
    API: {
      async fetch(request: Request) {
        expect(request.url).toBe(APP_ORIGIN + "/404.html");
        return new Response(request.method === "HEAD" ? null : "404", {
          status: 404,
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      },
    },
  };
  expect(await robots("GET", APP_ORIGIN).text()).toBe("User-agent: *\nAllow: /\n");
  const response = await sitemap("GET", env);
  check(response, "application/xml", staticCache);
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  expect(await response.text()).toBe(start + "</urlset>\n");
  check(await postsSitemap("GET", env), "text/html; charset=utf-8", "no-store", 404);
  expect((await postsSitemap("HEAD", env)).body).toBeNull();
});

test("HEAD は成功時も障害時も GET と同じステータスとヘッダーで本文なし", async () => {
  for (const env of [production, unavailable]) {
    for (const serve of [sitemap, postsSitemap, (method: string) => robots(method, origin)]) {
      const get = await serve("GET", env);
      const head = await serve("HEAD", env);
      expect(head.status).toBe(get.status);
      expect(Object.fromEntries(head.headers)).toEqual(Object.fromEntries(get.headers));
      expect(head.body).toBeNull();
    }
  }
});
