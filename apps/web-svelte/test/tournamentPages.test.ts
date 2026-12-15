import { test, expect } from "bun:test";
import { render } from "svelte/server";
import { compile } from "svelte/compiler";
import { validateDeploymentTournamentListHtml } from "../../../scripts/deploymentTournamentListHtml.ts";
import { tournamentPage } from "../src/lib/server/tournamentPages.ts";
import { detail, winner } from "./tournamentFixtures.ts";

Bun.plugin({
  name: "tournament-ssr",
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
      contents: compile(await Bun.file(path).text(), { filename: path, generate: "server" }).js
        .code,
      loader: "js",
    }));
  },
});
const { default: Page } = await import("../src/lib/components/tournaments/PublicTournament.svelte");
const origin = "https://tetraboard.net";
async function load(responses: Response[], id?: string, host = origin) {
  const urls: string[] = [];
  const result = await tournamentPage(
    {
      APP_ORIGIN: host,
      API: {
        async fetch(request) {
          expect(request.headers.has("cookie")).toBeFalse();
          urls.push(request.url.slice(host.length));
          return responses.shift()!;
        },
      },
    },
    id,
  );
  const { head, body } = render(Page, {
    props: { content: result.content, origin: host, indexable: origin === host, starting: true },
  });
  return { ...result, head, body, urls };
}
test("大会一覧の初期HTMLに全ページのリンク、開催日時、パンくずと共有用の情報を入れる", async () => {
  const item = {
    id: 7,
    game: "four-shogi",
    name: "冬の大会",
    status: "settling",
    entryCount: 1,
    startsAtMs: 1797129000000,
    endsAtMs: 1797132600000,
    winners: [],
  };
  const { head, body, urls, headers } = await load([
    Response.json({ tournaments: [item], nextCursor: "A:B", serverTimeMs: 1 }),
    Response.json({
      tournaments: [{ ...item, id: 6, status: "finished" }],
      nextCursor: null,
      serverTimeMs: 1,
    }),
  ]);
  validateDeploymentTournamentListHtml(head + body, { indexable: true });
  expect(urls).toEqual(["/api/tournaments?game=all", "/api/tournaments?game=all&cursor=A%3AB"]);
  expect(headers).toEqual({ "Cache-Control": "no-store" });
  expect(head).toContain("<title>大会一覧｜TetraBoard</title>");
  expect(head).toContain('name="description" content="TetraBoardで開催');
  expect(head).toContain('rel="canonical" href="https://tetraboard.net/tournaments"');
  expect(head).toContain('property="og:title"');
  expect(head).toContain('name="twitter:card"');
  expect(head).toContain("BreadcrumbList");
  expect(body).toMatch(
    /開催中.*\/tournaments\/7.*四人将棋.*日本時間.*次回の大会.*過去の大会.*\/tournaments\/6/s,
  );
});
test("開発環境の大会一覧の初期HTMLがデプロイ後の確認を通る", async () => {
  const { head, body } = await load(
    [Response.json({ tournaments: [], nextCursor: null, serverTimeMs: 1 })],
    undefined,
    "https://dev.tetraboard.net",
  );
  validateDeploymentTournamentListHtml(head + body, { indexable: false });
});
test("詳細は確定した順位を全ページから取り、未対局を除く", async () => {
  const { head, body, urls } = await load(
    [
      Response.json(detail("finished")),
      Response.json({ standings: [winner], nextCursor: "2", self: null }),
      Response.json({
        standings: [
          { ...winner, rank: 6, name: "<六位>" },
          { ...winner, rank: null, name: "未対局者" },
        ],
        nextCursor: null,
        self: null,
      }),
    ],
    "7",
  );
  expect(urls.at(-1)).toBe("/api/tournaments/7/standings?all=1&cursor=2");
  expect(head).toContain("冬の大会 結果｜TetraBoard");
  expect(head).toContain("四人将棋の大会の結果です。");
  expect(head).toContain('property="og:url" content="https://tetraboard.net/tournaments/7"');
  expect(head).toContain('rel="canonical" href="https://tetraboard.net/tournaments/7"');
  expect(head).toMatch(/BreadcrumbList.*大会一覧.*冬の大会/s);
  expect(body).toMatch(
    /大会の紹介.*順位表.*優勝者.*1.75点.*6位.*&lt;六位.*独自ルール.*三人攻撃禁止ON.*大会一覧へ/s,
  );
  expect(body).not.toContain("未対局者");
});
test("開催中の初期HTMLには暫定順位を入れず、開発環境は検索から外す", async () => {
  const { head, body, headers } = await load(
    [Response.json(detail("active"))],
    "7",
    "https://dev.tetraboard.net",
  );
  expect(body).toContain("開催中");
  expect(body).not.toContain("順位表");
  expect(head).toContain("noindex,follow");
  expect(headers["X-Robots-Tag"]).toBe("noindex, follow");
});
test("不正なIDは問い合わせず、存在しない大会と同じ404用の結果を返す", async () => {
  for (const id of ["0", "01", "abc", "9007199254740992", "7"]) {
    const { content, urls, headers, head, shell } = await load(
      [new Response(null, { status: 404 })],
      id,
    );
    if (id === "7") {
      expect(head).toContain("<title>TetraBoard</title>");
      expect(shell).toMatchObject({ ownMain: true, homeTo: "/games/four-shogi" });
    }
    expect(content).toBeNull();
    expect(urls.length).toBe(id === "7" ? 1 : 0);
    expect(headers).toEqual({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, follow" });
  }
});

test("取得期限を超えたときは404にせず検索から外し、通信を中断する", async () => {
  let signal: AbortSignal | undefined;
  const { headers, content } = await tournamentPage(
    {
      APP_ORIGIN: origin,
      API: {
        fetch(request) {
          signal = request.signal;
          return new Promise<Response>(() => {});
        },
      },
    },
    "7",
  );
  expect(content).toBeUndefined();
  expect(signal?.aborted).toBeTrue();
  expect(headers["X-Robots-Tag"]).toBe("noindex, follow");
});
