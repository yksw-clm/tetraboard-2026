import type { Room } from "@tetraboard/protocol";
import { nextPublicUpdateAt, publishRoom, type RoomOperation } from "./ports";

export function setRoomName(op: RoomOperation, hash: string, roomName: string | null) {
  const room = op.state.readRoom();
  if (!room) return { status: "not_found" as const };
  if (
    op.state.membership(hash)?.role !== "host" ||
    ("matchmaking" in room && room.matchmaking) ||
    ("tournamentId" in room && room.tournamentId !== undefined)
  )
    return { status: "forbidden" as const };
  if (room.status !== "waiting") return { status: "already_started" as const };
  return updateRoomName(op, room, roomName);
}

export function clearRoomName(op: RoomOperation) {
  const room = op.state.readRoom();
  if (!room) return { status: "not_found" as const };
  return updateRoomName(op, room, null);
}

function updateRoomName(op: RoomOperation, room: Room, roomName: string | null) {
  if ((room.roomName ?? null) === roomName) return { status: "unchanged" as const };
  const { roomName: _oldName, ...rest } = room;
  const updated = op.state.saveRoom({
    ...rest,
    ...(roomName === null ? {} : { roomName }),
    lastActivityAtMs: op.now,
    publicUpdatedAtMs: nextPublicUpdateAt(room, op.now),
  });
  publishRoom(op, updated);
  return { status: "updated" as const, room: updated };
}
