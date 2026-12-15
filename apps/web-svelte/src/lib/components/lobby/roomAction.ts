import type { LobbyRoomCard } from "@tetraboard/protocol/general-lobby";
import { isRatedMatchmakingGame } from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";

export function matchmakingPath(game: GameId) {
  return isRatedMatchmakingGame(game)
    ? `/games/${game}?matchmaking=1`
    : "/games/four-reversi?matchmaking=1";
}

export function roomAction(
  room: Pick<LobbyRoomCard, "id" | "game" | "instanceId" | "matchmaking" | "tournamentId">,
  intent: "watch" | "join",
) {
  if (intent === "watch") return `/rooms/${room.id}?invite=${room.instanceId}&watch=1`;
  if (room.matchmaking) return matchmakingPath(room.game);
  if (room.tournamentId) return `/tournaments/${room.tournamentId}`;
  return null;
}
