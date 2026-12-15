import type { GameId } from "@tetraboard/protocol/games";

const games = [
  "shogi",
  "four-shogi",
  "gomoku",
  "reversi",
  "four-gomoku",
  "four-reversi",
] as const satisfies readonly GameId[];
export type PracticeGame = (typeof games)[number];
export function match(value: string): value is PracticeGame {
  return games.some((game) => game === value);
}
