import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fourShogiRulesPath } from "@tetraboard/protocol/games";
import { howToPlayPath } from "@tetraboard/protocol/how-to-play-metadata";
import { routeGroup, routeGroups } from "../src/lib/routeGroups.ts";

const routesDir = join(import.meta.dirname, "../src/routes");
const routeFile = /^\+(page|server)(\.server)?\.(svelte|ts|js)$/;

/** src/routes の中で、ページか +server を持つディレクトリをルート ID にする。 */
function routeIdsOnDisk(): string[] {
  const ids = new Set<string>();
  for (const entry of readdirSync(routesDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !routeFile.test(entry.name)) continue;
    const dir = relative(routesDir, entry.parentPath).split(sep).join("/");
    ids.add(dir ? `/${dir}` : "/");
  }
  return [...ids].sort();
}

test("すべてのルートが、本番へ出すまとまりの表に 1 回だけある", () => {
  // ページを足して src/lib/routeGroups.ts に書き忘れると、ここで落ちる。
  expect(Object.keys(routeGroups).sort()).toEqual(routeIdsOnDisk());
});

test("四人将棋のルールと遊び方ガイドは公開ページの予算とスイッチを使う", () => {
  expect(routeGroup(fourShogiRulesPath)).toBe("public");
  expect(routeGroup(howToPlayPath)).toBe("public");
});

test("ゲームロビーは6ゲームだけを公開ページに通す", async () => {
  const { params } = await import("../src/params.ts");
  const { gameIds } = await import("@tetraboard/protocol/games");
  expect(routeGroup("/games/[gameId=lobbyGame]")).toBe("public");
  for (const game of [...gameIds, "unknown", "SHOGI", ""]) {
    const result = await params.lobbyGame["~standard"].validate(game);
    if (gameIds.some((id) => id === game)) expect(result).toMatchObject({ value: game });
    else expect(result.issues).toBeDefined();
  }
});

test("移行済みのレート戦だけ旧URLからロビーのダイアログへ転送する", async () => {
  const { redirectMatchmaking } = await import("../src/lib/server/matchmaking.ts");
  const { gameIds } = await import("@tetraboard/protocol/games");
  const rated = ["shogi", "four-shogi", "reversi", "four-reversi"];
  expect(routeGroup("/games/[gameId=lobbyGame]/matchmaking")).toBe("public");
  for (const game of [...gameIds, "unknown"]) {
    const response = redirectMatchmaking(game);
    if (rated.includes(game)) {
      expect(response?.status).toBe(302);
      expect(response?.headers.get("Location")).toBe(`/games/${game}?matchmaking=1`);
    } else expect(response).toBeNull();
  }
});

test("掲示板の総合一覧、ゲーム別一覧、詳細は公開ページ", () => {
  for (const id of ["/posts", "/games/[gameId=lobbyGame]/posts", "/posts/[number]"])
    expect(routeGroup(id)).toBe("public");
});

test("大会の一覧と詳細は公開ページの予算とスイッチを使う", () => {
  expect(routeGroup("/tournaments")).toBe("public");
  expect(routeGroup("/tournaments/[id]")).toBe("public");
});

test("プレイヤーとお知らせは公開ページで、index.html も動的な値として扱う", async () => {
  const { isIndexAlias } = await import("../src/hooks.ts");
  for (const id of ["/players/[profileId]", "/users/[handle]", "/updates", "/updates/[id]"])
    expect(routeGroup(id)).toBe("public");
  for (const path of [
    "/players/index.html",
    "/users/index.html",
    "/updates/index.html",
    "/updates/news/index.html",
  ])
    expect(isIndexAlias(path)).toBe(false);
});

test("練習ページは将棋と2人・4人の五目並べとリバーシだけを盤面のルートに通す", async () => {
  const { params } = await import("../src/params.ts");
  const { gameIds } = await import("@tetraboard/protocol/games");
  expect(routeGroup("/games/[gameId=practiceGame]/practice")).toBe("board");
  for (const game of [...gameIds, "unknown", "GOMOKU", ""]) {
    const result = await params.practiceGame["~standard"].validate(game);
    if (["shogi", "gomoku", "reversi", "four-gomoku", "four-reversi"].includes(game))
      expect(result).toMatchObject({ value: game });
    else expect(result.issues).toBeDefined();
  }
});
