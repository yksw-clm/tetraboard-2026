import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { createServer, type ViteDevServer } from "vite";
import { detailPage, timelinePage } from "../src/lib/server/posts.ts";
import { productionOrigin as origin } from "../src/lib/server/site.ts";

let server: ViteDevServer;
beforeAll(async () => {
  server = await createServer({
    root: resolve(import.meta.dirname, ".."),
    configFile: false,
    plugins: [
      tailwindcss(),
      svelte(),
      {
        name: "posts-ssr",
        resolveId(id) {
          if (id === "$app/state" || id === "$app/navigation") return "\0posts";
        },
        load(id) {
          if (id === "\0posts")
            return `export const page={status:404,route:{id:"/posts/[number]"},url:new URL("https://tetraboard.net/posts/999"),data:{}};
            export function goto(){throw Error("SSR navigation")}
            export function beforeNavigate(){}
            export function afterNavigate(){}
            export function refreshAll(){}`;
        },
      },
    ],
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  });
});
afterAll(async () => {
  await server?.close();
});
const base = {
  acceptingPosts: true,
  postingStopped: false,
  availableAtMs: 0,
  serverTimeMs: 1000,
  nextCursor: null,
};
const entry = {
  author: { name: "太郎", avatarUrl: null, profileTarget: null },
  text: "本文です " + origin + "/tournaments/12",
  own: false,
  liked: false,
  likeCount: 3,
};
const deleted = {
  id: "12345678-1234-4234-8234-123456789012",
  publicNumber: 12,
  gameId: "shogi",
  status: "deleted",
  postedAtMs: 100,
  replyCount: 1,
};
const post = { ...deleted, ...entry, status: "published" };
const replies = [
  {
    ...entry,
    id: "12345678-1234-4234-8234-123456789013",
    text: "返信です</script>",
    postedAtMs: 200,
  },
];
function environment(body: unknown, status = 200) {
  const requests: Request[] = [];
  const headers = new Headers();
  const set = (values: Record<string, string>) => {
    for (const [key, value] of Object.entries(values)) headers.set(key, value);
  };
  const env = {
    APP_ORIGIN: origin,
    API: {
      async fetch(req: Request) {
        requests.push(req);
        return Response.json(body, { status });
      },
    },
  };
  return { requests, headers, set, env };
}
async function renderPage(path: string, data: object) {
  const { render } = await server.ssrLoadModule("svelte/server");
  const page = await server.ssrLoadModule("/src/routes/" + path + ".svelte");
  return render(page.default, { props: { data: { origin, indexable: true, ...data } } });
}
const url = new URL("/posts/12", origin);
test("詳細は公開 API で取得し、本文・返信・共有情報・構造化データを出す", async () => {
  const { env, set, headers, requests } = environment({ ...base, post, replies, indexable: true });
  const data = await detailPage(env, set, url);
  expect(requests[0]?.url).toBe(origin + "/api/posts/12?includeAttachments=1&includeIndexable=1");
  expect(requests[0]?.headers.has("Cookie")).toBe(false);
  expect(requests[0]?.headers.get("X-Tetraboard-Board-Author-Username")).toBe("1");
  expect(headers.get("Cache-Control")).toBe("no-store");
  expect(headers.has("X-Robots-Tag")).toBe(false);
  const { body, head } = await renderPage("posts/[number]/+page", data);
  expect(body).toContain("本文です");
  expect(body).toContain("返信です&lt;/script");
  expect(body).toContain('href="' + origin + '/tournaments/12"');
  expect(head).toContain("将棋の掲示板 | TetraBoard");
  expect(head).toContain('name="description"');
  expect(head).toContain('property="og:image"');
  expect(head).toContain('rel="canonical" href="' + url.href + '"');
  expect(head).toContain('content="index,follow"');
  const json = JSON.parse(
    head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1],
  );
  expect(json).toMatchObject({
    "@type": "DiscussionForumPosting",
    text: entry.text,
    comment: [{ "@type": "Comment", text: replies[0]!.text }],
  });
});
test("削除後も返信が残るときは枠と返信を noindex で返す", async () => {
  const { env, set, headers } = environment({ ...base, post: deleted, replies, indexable: false });
  const { body, head } = await renderPage("posts/[number]/+page", await detailPage(env, set, url));
  expect(body).toContain("削除された投稿");
  expect(body).toContain("返信です");
  expect(head).not.toContain("DiscussionForumPosting");
  expect(head).toContain("noindex,follow");
  expect(headers.get("X-Robots-Tag")).toBe("noindex, follow");
});
test("番号、末尾スラッシュ、404 と障害を区別する", async () => {
  for (const path of [
    "/posts/abc/",
    "/posts/index.html",
    "/posts/0",
    "/posts/012",
    "/posts/1%2F2",
  ]) {
    const { env, set, requests } = environment(null);
    await expect(detailPage(env, set, new URL(path, origin))).rejects.toMatchObject({
      status: 404,
    });
    expect(requests).toHaveLength(0);
  }
  for (const path of ["/posts/%31%32", "/posts/12/"]) {
    const { env, set } = environment(null);
    await expect(detailPage(env, set, new URL(path + "?a=b", origin))).rejects.toMatchObject({
      status: 308,
      location: url.href + "?a=b",
    });
  }
  for (const status of [404, 500]) {
    const { env, set, headers } = environment(null, status);
    await expect(detailPage(env, set, url)).rejects.toMatchObject({
      status: status === 404 ? 404 : 503,
    });
    expect(headers.get("X-Robots-Tag")).toBe("noindex, follow");
  }
  expect((await renderPage("posts/+error", {})).body).toContain("投稿が見つかりません。");
});
test("総合とゲーム別の最初の一覧は noindex", async () => {
  for (const game of [null, "shogi"] as const) {
    const { env, set, headers, requests } = environment({ ...base, posts: [post] });
    const data = await timelinePage(env, set, game);
    const { body, head } = await renderPage(
      (game ? "games/[gameId=lobbyGame]/" : "") + "posts/+page",
      data,
    );
    expect(requests[0]?.url).toBe(
      origin + "/api" + (game ? "/games/shogi" : "") + "/posts?includeAttachments=1",
    );
    expect(body).toContain("本文です");
    expect(body).toContain('href="/posts/12"');
    expect(head).toContain("noindex,follow");
    expect(headers.get("X-Robots-Tag")).toBe("noindex, follow");
  }
});

test("本番以外の詳細は API が indexable を返しても検索対象にしない", async () => {
  const { env, set, headers } = environment({ ...base, post, replies, indexable: true });
  const data = await detailPage({ ...env, APP_ORIGIN: "https://dev.tetraboard.net" }, set, url);
  const { head } = await renderPage("posts/[number]/+page", { ...data, indexable: false });
  expect(head).toContain("noindex,follow");
  expect(headers.get("X-Robots-Tag")).toBe("noindex, follow");
});

test("投稿詳細の404と503はナビを隠し、画面高の外に上下の余白とスマホのナビ分を確保する", async () => {
  const { render } = await server.ssrLoadModule("svelte/server");
  const { page } = await server.ssrLoadModule("$app/state");
  const layout = await server.ssrLoadModule("/src/routes/+layout.svelte");
  const error = await server.ssrLoadModule("/src/routes/posts/+error.svelte");
  try {
    for (const status of [404, 503]) {
      page.status = status;
      const { body } = await render(layout.default, {
        props: { data: { passThroughRouteIds: [] }, children: error.default },
      });
      expect(body).not.toContain("<header");
      expect(body).not.toContain("下部ナビゲーション");
      expect(body).toContain(
        "[@media(max-width:767px)]:pb-[calc(64px+env(safe-area-inset-bottom))]",
      );
      expect(body.match(/<main\b/g)).toHaveLength(1);
      const main = body.match(/<main class="([^"]+)"/)?.[1].split(" ");
      expect(main).toEqual(
        expect.arrayContaining([
          "box-content",
          "min-h-dvh",
          "p-6",
          "flex",
          "flex-col",
          "items-center",
          "justify-center",
        ]),
      );
      expect(body).toContain("総合ロビーへ");
      expect(body).toContain(
        status === 404 ? "投稿が見つかりません。" : "投稿を取得できませんでした。",
      );
      expect(body.includes("再試行")).toBe(status === 503);
    }
  } finally {
    page.status = 404;
  }
});
