import { getPlayerProfileContract, type PlayerProfileQueryTarget } from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";

export function playerProfileApiUrl(
  target: PlayerProfileQueryTarget,
  game: GameId,
  { includeRating = true } = {},
) {
  const query = new URLSearchParams({
    ...target,
    game,
    includeBadges: "1",
    includeStats: "1",
    includeDetails: "1",
    ...(includeRating ? { includeRating: "1" } : {}),
  });
  return `/api${getPlayerProfileContract.path}?${query}`;
}

export { playerGameQuery, playerPagePath, playerUsernamePath } from "./playerPath.ts";
