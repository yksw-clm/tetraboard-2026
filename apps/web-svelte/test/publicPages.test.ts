import { beforeAll, afterAll, expect, test } from "bun:test";
import type { ViteDevServer } from "vite";
import { createPageServer, renderRoute } from "./pageServer.ts";
import { playerPage } from "../src/lib/server/player.ts";
import { updatesPage } from "../src/lib/server/updates.ts";
import { productionOrigin as origin } from "../src/lib/server/site.ts";
import { defaultGameId } from "@tetraboard/protocol/games";

import { ratedMatchmakingGameIds } from "@tetraboard/protocol";
let server: ViteDevServer;
beforeAll(async () => {
  server = await createPageServer();
});
afterAll(async () => {
  await server?.close();
});
const id = "12345678-1234-4234-8234-123456789012";
const post = { id: "news", title: "新機能のお知らせ", date: "2026-12-01", kind: "feature" };
const profile = {
  kind: "account",
  name: "花子",
  profileId: id,
  username: "hana",
  game: "reversi",
  avatarUrl: null,
  profileMessage: "よろしく",
  favoriteGames: ["shogi"],
  stats: { total: 2, wins: 1, losses: 1, draws: 0 },
};
const match = {
  id,
  game: "reversi",
  startedAtMs: 1,
  endedAtMs: 2,
  moveCount: 152,
  participants: ["black", "white"].map((color, seat) => ({
    ...(seat === 0 ? { kind: "human", avatarUrl: null } : { kind: "cpu", level: 1 }),
    id: id.slice(0, -1) + seat,
    name: "参加者" + seat,
    color,
    seat,
  })),
  result: { reason: "board_full", winner: "black", stoneCounts: { black: 40, white: 24 } },
};

function environment(body: unknown, status = 200) {
  const requests: Request[] = [];
  const headers = new Headers();
  const set = (values: Record<string, string>) => {
    for (const [key, value] of Object.entries(values)) headers.set(key, value);
  };
  const env = {
    APP_ORIGIN: origin,
    API: {
      async fetch(request: Request) {
        requests.push(request);
        const path = new URL(request.url).pathname;
        return Response.json(
          path.endsWith("/matches")
            ? { matches: [match] }
            : path.endsWith("/game-ratings")
              ? {
                  profileId: id,
                  games: Object.fromEntries(
                    ratedMatchmakingGameIds.map((game) => [
                      game,
                      game === "reversi"
                        ? { status: "rated", rating: 1534 }
                        : { status: "placement", games: 2 },
                    ]),
                  ),
                }
              : path.endsWith("/tournament-wins")
                ? { profileId: id, count: 2 }
                : body,
          { status },
        );
      },
    },
  };
  return { requests, env, set, headers };
}
function verify(result: ReturnType<typeof environment>, head: string, title: string) {
  expect(head).toContain("<title>" + title + "</title>");
  expect(head).toContain('name="robots" content="noindex,follow"');
  expect(head).toContain('property="og:site_name" content="TetraBoard"');
  expect(head).not.toContain('rel="canonical"');
  expect(head).not.toContain('name="description"');
  expect(result.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
  expect(result.headers.get("X-Robots-Tag")).toBe("noindex, follow");
  for (const req of result.requests) {
    expect(req.headers.has("Cookie")).toBe(false);
    expect(req.headers.has("Authorization")).toBe(false);
    expect(new URL(req.url).origin).toBe(origin);
  }
}
test("プロフィール、戦績、大会優勝と公開棋譜は Cookie なしで SSR する", async () => {
  for (const [route, target] of [
    ["users/[handle]", { handle: "@Hana" }],
    ["players/[profileId]", { profileId: id }],
  ] as const) {
    const result = environment(profile);
    const data = await playerPage(
      result.env,
      result.set,
      new URL("/users/%40Hana/?game=reversi&mode=doubles", origin),
      target,
    );
    expect(data.mode).toBe("singles");
    expect(result.requests.length).toBe(4);
    expect(result.requests[0]?.url).toContain("includeDetails=1");
    expect(result.requests[0]?.url).not.toContain("includeRating");
    expect(result.requests[1]?.url).toEndWith("/matches?game=reversi");
    const { head, body } = await renderRoute(server, route + "/+page", data);
    verify(result, head, "プレイヤーページ | TetraBoard");
    expect(body.replace(/<!--[\s\S]*?-->/g, "")).toContain(
      'CPUあり<span class="ml-2 tabular-nums">152手</span></span>',
    );
    for (const text of [
      "花子",
      "@hana",
      "よろしく",
      "1534",
      "認定戦 2/",
      "お気に入りゲーム",
      "大会優勝 2回",
      "2局 1勝1敗0分",
      "参加者0",
      "/matches/" + id,
    ])
      expect(body).toContain(text);
  }
});
test("不正な参照では API を呼ばず、不明なゲームは既定値にする", async () => {
  for (const target of [{ handle: "hana" }, { handle: "@" }, { profileId: "not-id" }]) {
    const result = environment(null);
    const data = await playerPage(
      result.env,
      result.set,
      new URL("/?game=unknown", origin),
      target,
    );
    expect(data.game).toBe(defaultGameId);
    expect(data.result.status).toBe(404);
    expect(result.requests).toHaveLength(0);
  }
});
test("お知らせのカーソルと本文、共通のメタ情報", async () => {
  const list = environment({
    announcements: [{ ...post, summary: "最初の行" }],
    nextCursor: "n+1",
  });
  const url = new URL("/updates/?cursor=a%2Fb&other=1", origin);
  const data = await updatesPage(list.env, list.set, url);
  expect(list.requests[0]?.url).toEndWith("/announcements?cursor=a%2Fb");
  const rendered = await renderRoute(server, "updates/+page", data);
  verify(list, rendered.head, "TetraBoard");
  for (const text of [
    "最初の行",
    "新機能",
    "全文を読む",
    "/updates/news",
    "/updates?cursor=n%2B1",
    "最新のお知らせへ",
  ])
    expect(rendered.body).toContain(text);
  const detail = environment({ ...post, body: "一行\n<script>" });
  const news = await updatesPage(detail.env, detail.set, url, "news");
  expect(detail.requests[0]?.url).toEndWith("/announcements/news");
  const { head, body } = await renderRoute(server, "updates/[id]/+page", news);
  verify(detail, head, "TetraBoard");
  expect(body).toContain("一行\n&lt;script");
  expect(body).toContain("お知らせ一覧へ");
});
test("存在しない場合だけ再試行を出さず、壊れた応答も取得障害にする", async () => {
  for (const status of [404, 500, 200]) {
    const result = environment({}, status);
    const url = new URL("/users/@hana", origin);
    const data = await playerPage(result.env, result.set, url, { handle: "@hana" });
    const player = await renderRoute(server, "users/[handle]/+page", data);
    verify(result, player.head, "プレイヤーページ | TetraBoard");
    expect(player.body).toContain(
      status === 404 ? "プロフィールを表示できません。" : "プレイヤー情報を取得できませんでした。",
    );
    const news = await updatesPage(result.env, result.set, url, "missing");
    const detail = await renderRoute(server, "updates/[id]/+page", news);
    verify(result, detail.head, "TetraBoard");
    expect(detail.body).toContain(
      status === 404 ? "お知らせが見つかりません。" : "お知らせを取得できませんでした。",
    );
    for (const { body } of [player, detail]) expect(body.includes("再試行")).toBe(status !== 404);
  }
});

test("ハンドル先頭の @ と %40 を通し、@ なしは Worker の 404 に任せる", async () => {
  const { handle } = await server.ssrLoadModule("/src/hooks.server.ts");
  for (const name of ["hana", "@hana", "%40hana", "@hana/"]) {
    const url = new URL("/users/" + name + "?game=shogi", origin);
    const event = { url, route: { id: "/users/[handle]" }, request: new Request(url) };
    const response = await handle({ event, resolve: async () => new Response("svelte") });
    expect(await response.text()).toBe(name === "hana" ? "worker" : "svelte");
  }
});

test("公開棋譜だけの障害はプロフィールを残し、404 では全体を非表示にする", async () => {
  for (const status of [404, 503]) {
    const { env, set } = environment(profile);
    const read = env.API.fetch;
    env.API.fetch = async (req) =>
      req.url.includes("/matches?") ? new Response(null, { status }) : read(req);
    const data = await playerPage(env, set, new URL("/users/@hana?game=reversi", origin), {
      handle: "@hana",
    });
    const { body } = await renderRoute(server, "users/[handle]/+page", data);
    expect(body.includes("花子")).toBe(status !== 404);
    expect(body).toContain(
      status === 404 ? "プロフィールを表示できません。" : "公開棋譜を取得できませんでした。",
    );
  }
});

test("大会の index.html は Worker に渡し、プレイヤーとお知らせでは動的な値として扱う", async () => {
  const { handle } = await server.ssrLoadModule("/src/hooks.server.ts");
  for (const [id, path, expected] of [
    ["/tournaments", "/tournaments/index.html", "worker"],
    ["/tournaments/[id]", "/tournaments/12/index.html", "worker"],
    ["/players/[profileId]", "/players/index.html", "svelte"],
    ["/users/[handle]", "/users/index.html", "worker"],
    ["/updates/[id]", "/updates/index.html", "svelte"],
  ] as const) {
    const url = new URL(path, origin);
    const event = { url, route: { id }, request: new Request(url) };
    const response = await handle({ event, resolve: async () => new Response("svelte") });
    expect(response.status).toBe(expected === "worker" ? 404 : 200);
    expect(await response.text()).toBe(expected);
  }
});

test("ログインと初回設定、マイページの初回 HTML は訪問の目印と索引除外を含み、本人を取得しない", async () => {
  const { visitContract } = await import("@tetraboard/protocol/visits");
  const { render } = await server.ssrLoadModule("svelte/server");
  const { page } = await server.ssrLoadModule("$app/state");
  const layout = await server.ssrLoadModule("/src/routes/+layout.svelte");

  const previous = { ...page };
  try {
    for (const path of [
      "/login",
      "/login?error=state_mismatch",
      "/account",
      "/account/settings",
      "/account/deletion",
      "/account/setup",
      "/account/setup?guestMerge=1",
    ]) {
      const id = new URL(path, origin).pathname;
      const route = await server.ssrLoadModule(`/src/routes${id}/+page.ts`);
      const component = await server.ssrLoadModule(`/src/routes${id}/+page.svelte`);
      expect(route.ssr).not.toBe(false);
      const { headers, set } = environment(null);
      const url = new URL(path, origin);
      const data = await route.load({ url, setHeaders: set });
      Object.assign(page, { status: 200, route: { id }, url, data });
      const { head, body } = await render(layout.default, {
        props: { data, children: (renderer: unknown) => component.default(renderer, { data }) },
      });
      expect(headers.get("X-Robots-Tag")).toBe("noindex, follow");
      expect(head).toContain('name="robots" content="noindex,follow"');
      const { name, content } = visitContract.meta;
      expect(head).toContain(`name="${name}" content="${content}"`);
      expect(body).toContain("ログイン状態を確認しています…");
      expect(body).not.toContain("Googleで続ける");
      expect(body).not.toContain("プロフィールを作成");
      if (id === "/account/settings" || id === "/account/deletion")
        expect(head).toContain("<title>TetraBoard</title>");
      if (id === "/account") {
        expect(body).toContain('aria-label="プロフィールのゲーム"');
        expect(body).not.toContain("プロフィールを編集");
        expect(body).not.toContain("profileMessage");
      }
      expect(body).not.toContain("profileCompleted");
      expect(body).not.toContain("username");
      expect(body).toContain(
        "[@media(max-width:767px)]:mb-[calc(64px+env(safe-area-inset-bottom))]",
      );
      expect(body).not.toContain("pb-[calc(64px+env(safe-area-inset-bottom))]");
    }
  } finally {
    Object.assign(page, previous);
  }
});
