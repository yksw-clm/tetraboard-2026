import type { GameId } from "@tetraboard/protocol/games";
import { lobbyRoomCardsSchema, type LobbyRoomCard } from "@tetraboard/protocol/general-lobby";
import { lobbyRequest } from "./lobbyRequest.ts";

export type CapacityFilter = "all" | 2 | 4;
function priority(room: LobbyRoomCard) {
  return room.status === "waiting" ? (room.openSeats > 0 ? 0 : 1) : 2;
}

export async function readRooms(capacity: CapacityFilter, signal: AbortSignal, game?: GameId) {
  let cursor: string | null = null;
  const seenCursors = new Set<string>();
  const collected = new Map<string, LobbyRoomCard>();
  do {
    const query = new URLSearchParams({
      view: "cards",
      includeMatchKind: "1",
      includeMatchSequence: "1",
      includeRoomName: "1",
    });

    if (game) query.set("game", game);
    if (capacity !== "all") query.set("capacity", String(capacity));
    if (cursor) {
      seenCursors.add(cursor);
      query.set("cursor", cursor);
    }
    const result = await lobbyRequest(`/lobby/rooms?${query}`, lobbyRoomCardsSchema, signal);
    signal.throwIfAborted();
    if (
      result.rooms.some(
        (room) =>
          (game && room.game !== game) || (capacity !== "all" && room.capacity !== capacity),
      )
    )
      throw new Error("一覧の取得条件が一致しませんでした。もう一度お試しください。");
    for (const room of result.rooms) {
      const previous = collected.get(room.id);
      if (!previous || room.updatedAtMs >= previous.updatedAtMs) collected.set(room.id, room);
    }
    cursor = result.nextCursor;
    if (cursor && seenCursors.has(cursor))
      throw new Error("一覧を最後まで取得できませんでした。もう一度お試しください。");
  } while (cursor !== null);
  signal.throwIfAborted();
  return [...collected.values()].sort(
    (a, b) =>
      priority(a) - priority(b) || b.updatedAtMs - a.updatedAtMs || Number(b.id) - Number(a.id),
  );
}
