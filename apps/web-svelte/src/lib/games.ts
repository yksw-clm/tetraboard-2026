import { gameCatalog, gameIds, type GameId } from "@tetraboard/protocol/games";
import fourReversi from "./assets/boards/four-reversi.webp";
import reversi from "./assets/boards/reversi.webp";
import fourShogi from "./assets/boards/four-shogi.webp";
import shogi from "./assets/boards/shogi.webp";
import gomoku from "./assets/boards/gomoku.webp";

const boards = {
  "four-reversi": { src: fourReversi, width: 264, height: 264, style: "reversi" },
  reversi: { src: reversi, width: 264, height: 264, style: "reversi" },
  "four-shogi": { src: fourShogi, width: 250, height: 250, style: "shogi" },
  shogi: { src: shogi, width: 250, height: 250, style: "shogi" },
  gomoku: { src: gomoku, width: 264, height: 264, style: "gomoku" },
  "four-gomoku": { src: gomoku, width: 264, height: 264, style: "gomoku" },
} as const satisfies Record<GameId, { src: string; width: number; height: number; style: string }>;

export function gameDefinition(id: GameId) {
  const { name, lobbyPath: href, capacity } = gameCatalog[id];
  return { id, name, href, capacity, ...boards[id] };
}
export const games = gameIds.map(gameDefinition);
