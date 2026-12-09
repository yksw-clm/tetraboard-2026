import type { GameId } from "@tetraboard/protocol/games";
import type { BoardAppearanceFamily } from "./boardAppearance";

const families: Partial<Record<GameId, BoardAppearanceFamily>> = {
  shogi: "shogi",
  "four-shogi": "shogi",
  reversi: "reversi",
  "four-reversi": "reversi",
  gomoku: "gomoku",
  "four-gomoku": "gomoku",
};

export function boardAppearanceFamily(game: GameId): BoardAppearanceFamily | undefined {
  return families[game];
}
