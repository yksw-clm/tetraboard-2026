import type { Room } from "@tetraboard/protocol";
import { nextPublicUpdateAt, publishRoom, type RoomOperation } from "./ports";
import { roomSettingsRejection } from "./settingsAccess";

export function setRoomName(
  op: RoomOperation,
  hash: string,
  roomName: string | null,
  expectedPublicUpdatedAtMs: number,
) {
  const room = op.state.readRoom();
  if (!room) return { status: "not_found" as const };
  const rejection = roomSettingsRejection(op, room, hash, expectedPublicUpdatedAtMs);
  if (rejection !== null) return { status: rejection };
  return updateRoomName(op, room, roomName);
}

export function clearRoomName(op: RoomOperation) {
  const room = op.state.readRoom();
  if (!room) return { status: "not_found" as const };
  return updateRoomName(op, room, null);
}

export function withRoomName(room: Room, roomName: string | null | undefined): Room {
  if (roomName === undefined || (room.roomName ?? null) === roomName) return room;
  if (roomName !== null) return { ...room, roomName };
  const { roomName: _oldName, ...rest } = room;
  return rest;
}

export function updateRoomName(op: RoomOperation, room: Room, roomName: string | null) {
  const namedRoom = withRoomName(room, roomName);
  if (namedRoom === room) return { status: "unchanged" as const };
  const updated = op.state.saveRoom({
    ...namedRoom,
    lastActivityAtMs: op.now,
    publicUpdatedAtMs: nextPublicUpdateAt(room, op.now),
  });
  publishRoom(op, updated);
  return { status: "updated" as const, room: updated };
}
