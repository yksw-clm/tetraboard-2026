import { gameCatalog, gameIds, type GameId } from "@tetraboard/protocol/games";

export const publicOrigin = import.meta.env?.VITE_PUBLIC_ORIGIN ?? "https://tetraboard.net";
export const searchIndexable = import.meta.env?.VITE_SEARCH_INDEXABLE !== "false";

export function lobbyGameForPath(path: string): GameId | undefined {
  return gameIds.find((game) => path === gameCatalog[game].lobbyPath);
}

export function lobbyCanonical(game: GameId): string {
  return `${publicOrigin}${gameCatalog[game].lobbyPath}`;
}
