import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { readRooms } from "../src/lib/components/lobby/readRooms.ts";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { createServer, type ViteDevServer } from "vite";
import { gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { generalLobbyMetadata } from "@tetraboard/protocol/lobby-metadata";
import { openGraphTags } from "@tetraboard/protocol/room-sharing";
import { renderWebSiteJsonLd } from "@tetraboard/protocol/structured-data";
import { validateDeploymentGeneralLobbyHtml } from "../../../scripts/deploymentLobbyHtml.ts";
import { routeGroup } from "../src/lib/routeGroups.ts";
import { displayOrder, sectionOrder } from "../src/lib/components/lobby/order.ts";
import { roomAction } from "../src/lib/components/lobby/roomAction.ts";
import { productionOrigin } from "../src/lib/server/site.ts";
import { load } from "../src/routes/+page.server.ts";

let server: ViteDevServer;
beforeAll(async () => {
  server = await createServer({
    root: resolve(import.meta.dirname, ".."),
    configFile: false,
    plugins: [
      tailwindcss(),
      svelte(),
      {
        name: "lobby-ssr",
        resolveId(id) {
          if (id === "cloudflare:workers") return "\0workers";
          if (id === "$app/state") return "\0state";
          if (id === "$app/navigation") return "\0navigation";
        },
        load(id) {
          if (id === "\0workers")
            return "export const env = { API: { fetch: request => new Response(request.url) } }";
          if (id === "\0state")
            return `export const page = {status:200,url:new URL("https://tetraboard.net/"),data:${JSON.stringify(load())}}`;
          if (id === "\0navigation")
            return 'export function goto(){throw Error("SSR navigation")} export function beforeNavigate(){} export function afterNavigate(){}';
        },
      },
    ],
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  });
});
afterAll(async () => {
  await server?.close();
});

test("総合ロビーは公開ページで、ロビー背景を使い、本文とフッターを自分で描画する", () => {
  expect(routeGroup("/")).toBe("public");
  expect(load().shell).toMatchObject({
    homeLabel: "TetraBoard 総合ロビー",
    background: "lobby",
    ownMain: true,
  });
  expect(load().shell).not.toHaveProperty("footer");
});
test("総合ロビーの殻は初期ナビだけを追加し、main とフッターを重ねない", async () => {
  const { render } = await server.ssrLoadModule("svelte/server");
  const layout = await server.ssrLoadModule("/src/routes/+layout.svelte");
  const { body } = await render(layout.default, {
    props: { data: { passThroughRouteIds: [] }, children: () => {} },
  });
  expect(body).toContain('href="/posts"');
  expect(body).not.toContain("<main");
  expect(body).not.toContain("<footer");
});

test("総合ロビーの main に本文幅を指定し、末尾にフッターを置く", async () => {
  const { render } = await server.ssrLoadModule("svelte/server");
  const page = await server.ssrLoadModule("/src/routes/+page.svelte");
  const { body } = await render(page.default, {
    props: { data: { ...load(), origin: "https://tetraboard.net", indexable: true } },
  });
  expect(body.match(/<main\b/g)).toHaveLength(1);
  expect(body.match(/<footer\b/g)).toHaveLength(1);
  expect(body).toMatch(/<main\b[^>]*>[\s\S]*<footer\b[\s\S]*<\/footer>[\s\S]*<\/main>/);
  expect(body).toContain("max-w-[1148px] flex-col gap-[22px] px-6 py-6");
  const footer = body.slice(body.indexOf("<footer"), body.indexOf("</main>"));
  expect(footer).toContain(
    "border-t border-solid border-lobby-footer-line pt-[14px] pb-5 text-center text-xs text-muted",
  );
  expect(footer).toContain("mb-3 flex flex-wrap items-center justify-center gap-3");
  expect(footer).toContain("不具合・ご意見");
  expect(footer).toContain("お知らせ");
  expect(footer).toContain("© 2026 chaossi · TetraBoard");
  expect([...footer.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual([
    "/feedback",
    "/updates",
    "/terms",
    "/privacy",
  ]);
});
for (const indexable of [true, false]) {
  test(`総合ロビーの初期 HTML に紹介、ゲーム、検索と共有の情報を含む（検索対象 ${indexable}）`, async () => {
    const origin = indexable ? "https://tetraboard.net" : "https://dev.tetraboard.net";
    const url = origin + "/";
    const { render } = await server.ssrLoadModule("svelte/server");
    const page = await server.ssrLoadModule("/src/routes/+page.svelte");
    const { head, body } = await render(page.default, {
      props: { data: { ...load(), origin, indexable } },
    });
    validateDeploymentGeneralLobbyHtml(head + body, { publicOrigin: origin });
    expect(head).toContain(`<title>${generalLobbyMetadata.title}</title>`);
    expect(head).toContain(`name="description" content="${generalLobbyMetadata.description}"`);
    expect(head).toContain(`rel="canonical" href="${url}"`);
    expect(head).toContain(`name="robots" content="${indexable ? "index" : "noindex"},follow"`);
    for (const tag of openGraphTags(generalLobbyMetadata, url))
      expect(head).toContain(`${tag.kind}="${tag.key}" content="${tag.value}"`);
    expect(head).toContain(renderWebSiteJsonLd(url));
    expect(body).toContain('<h1 aria-label="TetraBoard"');
    expect(body).toContain(
      "将棋・リバーシ・五目並べを、二人でも四人でも。気軽に対戦や観戦を楽しめるオンラインボードゲームサイトです。",
    );
    expect(body).toContain('href="https://x.com/tetraboard"');
    expect(body).toContain("@tetraboard");
    expect(body).toContain("ゲーム一覧");
    expect(body).toContain('href="/how-to-play"');
    expect(body).toContain("遊び方ガイド");
    for (const game of gameIds) {
      expect(body).toContain(`href="${gameCatalog[game].lobbyPath}"`);
      expect(body).toContain(gameCatalog[game].name);
    }
    expect(body).not.toContain('href="/daily"');
    expect(body.indexOf("大会一覧")).toBeLessThan(body.indexOf("最近行われた対局"));
    expect(body).toContain("[@media(max-width:767px)]:order-first");
  });
}
test("ゲーム一覧と作成用の順序、画面幅による大会と対局の順序", () => {
  expect(displayOrder).toEqual([
    "four-shogi",
    "four-reversi",
    "four-gomoku",
    "shogi",
    "reversi",
    "gomoku",
  ]);
  expect(sectionOrder(false)).toEqual(["tournaments", "matches"]);
  expect(sectionOrder(true)).toEqual(["matches", "tournaments"]);
});
test("観戦はルーム世代を渡し、参加はマッチング、大会、通常入室の順で判定する", () => {
  const room = {
    id: "12345",
    instanceId: "a43dce75-65c4-4818-b279-12141ae374ad",
    game: "shogi",
  } as const;
  expect(roomAction({ ...room, matchmaking: true, tournamentId: 5 }, "watch")).toBe(
    `/rooms/12345?invite=${room.instanceId}&watch=1`,
  );
  expect(roomAction({ ...room, matchmaking: true, tournamentId: 5 }, "join")).toBe(
    "/games/shogi?matchmaking=1",
  );
  expect(roomAction({ ...room, game: "gomoku", matchmaking: true }, "join")).toBe(
    "/games/four-reversi?matchmaking=1",
  );
  expect(roomAction({ ...room, tournamentId: 5 }, "join")).toBe("/tournaments/5");
  expect(roomAction(room, "join")).toBeNull();
});

test("公開ルームは全ページを読み、同じ番号は最新の状態にまとめ、募集中、満員、対局中の順にする", async () => {
  const room = {
    id: "12345",
    instanceId: "11111111-1111-4111-8111-111111111111",
    game: "four-reversi",
    mode: "singles",
    timeControl: { mainTimeMs: 300000, byoyomiMs: 30000 },
    status: "waiting",
    hostName: "募集者",
    humanCount: 1,
    cpuCount: 0,
    capacity: 4,
    openSeats: 3,
    updatedAtMs: 1,
    participants: [{ kind: "human", avatarUrl: null, profileTarget: null }],
  };
  const pages = [
    {
      rooms: [
        room,
        {
          ...room,
          id: "12346",
          humanCount: 4,
          openSeats: 0,
          participants: Array(4).fill(room.participants[0]),
        },
      ],
      nextCursor: "1:2:12346",
    },
    {
      rooms: [
        { ...room, status: "playing", openSeats: 0, updatedAtMs: 2 },
        { ...room, id: "12347" },
      ],
      nextCursor: null,
    },
  ];
  const fetcher = spyOn(globalThis, "fetch");
  for (const page of pages)
    fetcher.mockResolvedValueOnce(Response.json({ ...page, totalCount: 3 }));
  fetcher.mockResolvedValueOnce(Response.json({ totalCount: 3 }));
  try {
    const rooms = await readRooms(4, new AbortController().signal);
    expect(rooms.map((r) => r.id)).toEqual(["12347", "12346", "12345"]);
    const url =
      "/api/lobby/rooms?view=cards&includeMatchKind=1&includeMatchSequence=1&includeRoomName=1&capacity=4";
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([url, url + "&cursor=1%3A2%3A12346"]);
    await expect(readRooms(4, new AbortController().signal)).rejects.toThrow();
  } finally {
    fetcher.mockRestore();
  }
});

for (const game of gameIds)
  test(`${game} の初期 HTML が配信検査を通り、紹介・主要ルールと該当する FAQ を含む`, async () => {
    const { name, lobbyPath } = gameCatalog[game];
    const { validateDeploymentLobbyHtml } = await import("../../../scripts/deploymentLobbyHtml.ts");
    const route = "/src/routes/games/[gameId=lobbyGame]/+page";
    const { load } = await server.ssrLoadModule(route + ".server.ts");
    const page = await server.ssrLoadModule(route + ".svelte");
    const layout = await server.ssrLoadModule("/src/routes/+layout.svelte");
    const state = await server.ssrLoadModule("$app/state");
    const { render } = await server.ssrLoadModule("svelte/server");
    for (const indexable of [false, true]) {
      const origin = indexable ? productionOrigin : "https://dev.example.com";
      const data = { ...load({ params: { gameId: game } }), origin, indexable };
      expect(data.shell.homeLabel).toBe(`TetraBoard ${name}のロビー`);
      expect(data.shell.ownMain).toBe(true);
      state.page.url = new URL(lobbyPath, origin);
      state.page.data = data;
      state.page.route = { id: "/games/[gameId=lobbyGame]" };
      const { head, body } = await render(layout.default, {
        props: {
          data: { passThroughRouteIds: [] },
          children: (renderer: unknown) => page.default(renderer, { data }),
        },
      });
      expect(body.match(/<main\b/g)).toHaveLength(1);
      validateDeploymentLobbyHtml(head + body, game, {
        publicOrigin: origin,
        searchIndexable: indexable,
      });
      expect(body).toMatch(new RegExp(`<h1[^>]*>${name}</h1>`));
      expect(body).toContain(`data-public-lobby="${game}"`);
      expect(body).toContain('aria-current="page"');
      if (game === "four-gomoku") expect(body).toContain("遊び始め方");
      else {
        expect(body).toContain('href="/how-to-play"');
        expect(body).toContain("TetraBoardの主要ルール");
      }
      if (game === "four-shogi") expect(body).toContain("ルールを詳しく見る");
      expect(body).not.toContain("ランキングを読み込んでいます");
      for (const rule of data.content.rules) expect(body).toContain(rule);
      for (const { question, answer } of data.questions ?? []) {
        expect(body).toContain(question);
        expect(body).toContain(answer);
      }
      expect(head).toContain('name="description" content="' + data.content.description + '"');
      expect(head).toContain('rel="canonical" href="' + origin + lobbyPath + '"');
      expect(head).toContain('property="og:image"');
      expect(head).toContain('property="og:url" content="' + origin + lobbyPath + '"');
      const script = head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      const json = JSON.parse(script![1]!);
      expect(JSON.stringify(json)).toContain("BreadcrumbList");
      expect(JSON.stringify(json).includes("FAQPage")).toBe(game !== "four-gomoku");
    }
  });

test("旧マッチングURLは四人リバーシを転送し、五目並べをクエリごとWorkerに渡す", async () => {
  const { GET } = await server.ssrLoadModule(
    "/src/routes/games/[gameId=lobbyGame]/matchmaking/+server.ts",
  );
  const read = (gameId: string) =>
    GET({
      params: { gameId },
      request: new Request(`${productionOrigin}/games/${gameId}/matchmaking?from=old`),
    });
  const rated = await read("four-reversi");
  expect(rated.status).toBe(302);
  expect(rated.headers.get("Location")).toBe("/games/four-reversi?matchmaking=1");
  const forwarded = await read("gomoku");
  expect(await forwarded.text()).toBe(productionOrigin + "/games/gomoku/matchmaking?from=old");
});
