import { isRatedMatchmakingGame } from "@tetraboard/protocol";
import { matchmakingPath } from "../components/lobby/roomAction.ts";
import { match } from "../../params/lobbyGame.ts";

export function redirectMatchmaking(game: string) {
  if (!match(game) || !isRatedMatchmakingGame(game)) return null;
  return new Response(null, { status: 302, headers: { Location: matchmakingPath(game) } });
}
