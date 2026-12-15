import { gameIds, type GameId } from "@tetraboard/protocol/games";

const preferred: readonly GameId[] = [
  "four-shogi",
  "four-reversi",
  "four-gomoku",
  "shogi",
  "reversi",
  "gomoku",
];
export const displayOrder = [...preferred, ...gameIds.filter((game) => !preferred.includes(game))];

export function sectionOrder(mobile: boolean) {
  return mobile ? (["matches", "tournaments"] as const) : (["tournaments", "matches"] as const);
}
