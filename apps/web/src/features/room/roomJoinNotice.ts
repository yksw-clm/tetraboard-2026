import type { Room } from "@tetraboard/protocol";
import { managedRoomPath } from "../matchmaking/managedRoom";

export function canUseRoomJoinNotice(room: Room, playerId: string | undefined): boolean {
  return (
    room.status === "waiting" &&
    managedRoomPath(room) === null &&
    room.players.some(
      (player) => player.id === playerId && player.kind === "human" && !player.retired,
    )
  );
}

export function roomJoinNoticePlayers(
  room: Room,
  playerId: string | undefined,
  joined: Room["players"][number][],
) {
  if (!canUseRoomJoinNotice(room, playerId)) return [];
  return joined.filter((player) => player.kind === "human" && player.id !== playerId);
}
