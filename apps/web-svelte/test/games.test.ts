import { expect, test } from "bun:test";
import { gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { gameIconBackground, games, gameThumbnailBackground } from "../src/lib/games.ts";

test("一覧はゲームの定義から、表示順のまま全ゲームを作る", () => {
  expect(games.map((game) => game.id)).toEqual([...gameIds]);
  for (const game of games) {
    expect(game.name).toBe(gameCatalog[game.id].name);
    expect(game.href).toBe(gameCatalog[game.id].lobbyPath);
    expect(game.capacity).toBe(gameCatalog[game.id].capacity);
    expect(game.color).toBe(`var(--tb-game-${game.id})`);
  }
});

test("ゲームごとに別のサムネイルを持ち、アイコンは同じ画像を切り抜く", () => {
  expect(new Set(games.map((game) => game.thumbnail)).size).toBe(games.length);
  for (const game of games) {
    expect(game.thumbnail).toContain(`${game.id}.jpg`);
    expect(gameThumbnailBackground(game)).toStartWith(`url("${game.thumbnail}") center / cover`);
    expect(gameIconBackground(game)).toBe(
      `url("${game.thumbnail}") ${game.icon.x} ${game.icon.y} / ${game.icon.size} auto no-repeat, ${game.color}`,
    );
  }
});
