import type { Room } from "@tetraboard/protocol";
import type { RoomOperation } from "./ports";

export function roomSettingsRejection(
  op: RoomOperation,
  room: Room,
  hash: string,
  expectedPublicUpdatedAtMs: number,
): "forbidden" | "already_started" | "room_changed" | null {
  if (
    op.state.membership(hash)?.role !== "host" ||
    ("matchmaking" in room && room.matchmaking) ||
    ("tournamentId" in room && room.tournamentId !== undefined)
  )
    return "forbidden";
  if (room.status !== "waiting") return "already_started";
  if (room.publicUpdatedAtMs !== expectedPublicUpdatedAtMs) return "room_changed";
  return null;
}
