import { expect, test } from "bun:test";
import { gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { games } from "../src/lib/games.ts";
test("全ゲームに React 版と同じ盤面を割り当て、五目並べの画像は共用する", () => {
  expect(games.map((g) => g.id)).toEqual([...gameIds]);
  for (const g of games) {
    const game = gameCatalog[g.id];
    expect([g.name, g.href, g.capacity]).toEqual([game.name, game.lobbyPath, game.capacity]);
    expect(g.src).toEndWith("/" + (g.id === "four-gomoku" ? "gomoku" : g.id) + ".webp");
    expect(g.width).toBe(g.id.includes("shogi") ? 250 : 264);
  }
});
