import type { Room } from "@tetraboard/protocol";
import { managedRoomPath } from "../matchmaking/managedRoom";
import { addedRoomPlayers } from "./roomSoundEvents";

export function canUseRoomJoinNotice(room: Room, playerId: string | undefined): boolean {
  return (
    room.status === "waiting" &&
    managedRoomPath(room) === null &&
    room.players.some(
      (player) => player.id === playerId && player.kind === "human" && !player.retired,
    )
  );
}

export function roomJoinNoticeNames(previous: Room, room: Room, playerId: string | undefined) {
  if (previous.instanceId !== room.instanceId || !canUseRoomJoinNotice(room, playerId)) return [];
  return addedRoomPlayers(previous, room)
    .filter((player) => player.kind === "human" && player.id !== playerId)
    .map((player) => player.name);
}
