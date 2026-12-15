import type { GameId } from "@tetraboard/protocol/games";

const lobbyGames = ["shogi"] as const satisfies readonly GameId[];
export type LobbyGame = (typeof lobbyGames)[number];
export function match(value: string): value is LobbyGame {
  return lobbyGames.some((game) => game === value);
}
