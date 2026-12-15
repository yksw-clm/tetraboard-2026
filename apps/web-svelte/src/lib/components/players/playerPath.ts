import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
import type { RoomMode } from "@tetraboard/protocol";

export function playerGameQuery(game: GameId, mode: RoomMode) {
  const query = new URLSearchParams({ game });
  if (gameCatalog[game].hasModes) query.set("mode", mode);
  return query;
}

export function playerUsernamePath(username: string) {
  return `/users/@${encodeURIComponent(username)}`;
}

export function playerPagePath(
  profile: { profileId: string; username?: string | null },
  game: GameId,
  mode: RoomMode,
) {
  const path = profile.username
    ? playerUsernamePath(profile.username)
    : `/players/${profile.profileId}`;
  return `${path}?${playerGameQuery(game, mode)}`;
}
