import type { Room } from "@tetraboard/protocol";
import { roomIdleMs } from "@tetraboard/context-room";
import type { MatchParticipantIdentityRecord } from "@tetraboard/context-record";
import { departedKey, inspectStoredRoom, isHumanParticipant } from "../../adapters/room/state";
import { storedAccount } from "../../flows/accountSeats/seats";
import { matchStartKey, pendingMatchPrefix } from "../../adapters/record/matchStore";
import {
  pendingShogiMatchPrefix,
  pendingStandardShogiMatchPrefix,
  shogiMatchStartKey,
  standardShogiMatchStartKey,
  type ActiveShogiMatch,
} from "../../adapters/record/shogiMatchStore";
import { readChat } from "./chat";
import type { RoomRuntime } from "./runtime";

type MatchStart = MatchParticipantIdentityRecord & {
  instanceId: string;
  roomId: string;
  startedAtMs: number;
};

function readActiveMatch(runtime: RoomRuntime, room: Room): MatchStart | undefined {
  if (room.status !== "playing") return;
  const storage = runtime.ctx.storage.kv;
  const start =
    room.settings.game === "four-shogi"
      ? storage.get<ActiveShogiMatch>(shogiMatchStartKey)?.start
      : storage.get<MatchStart>(
          room.settings.game === "shogi" ? standardShogiMatchStartKey : matchStartKey,
        );
  if (
    start?.id === room.roundId &&
    start.instanceId === room.instanceId &&
    start.roomId === room.id
  )
    return start;
}

function readSeats(runtime: RoomRuntime, room: Room, active: MatchStart | undefined, now: number) {
  return room.players.flatMap((player) => {
    if (player.kind !== "human" || player.retired) return [];
    const seat = storedAccount(runtime, player.id);
    if (
      !seat?.accountId ||
      seat.playerId !== player.id ||
      seat.roomId !== room.id ||
      seat.instanceId !== room.instanceId
    )
      return [];
    const inRoom = isHumanParticipant(runtime, player);
    if (inRoom) {
      if (player.reconnectDeadline !== null && player.reconnectDeadline <= now) return [];
    } else {
      // 継続中の対局に残る公開席は、退室後も開始時の参加者を表示します。
      if (
        seat.occupying !== false ||
        !runtime.ctx.storage.kv.get(departedKey(player.id)) ||
        !active?.participants.some(
          (captured) =>
            captured.id === player.id &&
            captured.kind === "human" &&
            !captured.retired &&
            captured.accountId === seat.accountId,
        )
      )
        return [];
    }
    return [{ playerId: player.id, accountId: seat.accountId, inRoom }];
  });
}

function readPendingResult(runtime: RoomRuntime, room: Room, roundId: string) {
  const prefix =
    room.settings.game === "four-shogi"
      ? pendingShogiMatchPrefix
      : room.settings.game === "shogi"
        ? pendingStandardShogiMatchPrefix
        : pendingMatchPrefix;
  const pending = runtime.ctx.storage.kv.get<{
    record: MatchStart & { endedAtMs: number };
  }>(prefix + roundId)?.record;
  if (
    pending?.id !== roundId ||
    pending.instanceId !== room.instanceId ||
    pending.roomId !== room.id
  )
    return null;
  const { id, roomId, instanceId, startedAtMs, endedAtMs } = pending;
  const participants = pending.participants.map(
    (player): MatchParticipantIdentityRecord["participants"][number] => {
      const { id, name } = player;
      return player.kind === "human"
        ? { id, name, kind: player.kind, accountId: player.accountId, retired: player.retired }
        : { id, name, kind: player.kind };
    },
  );
  return { id, roomId, instanceId, startedAtMs, endedAtMs, participants };
}

function readMessages(runtime: RoomRuntime, ids: string[]) {
  if (!ids.length) return [];
  const requested = new Set(ids);
  return readChat(runtime).flatMap((entry) =>
    entry.kind === "player" && requested.has(entry.id)
      ? [{ id: entry.id, senderId: entry.senderId, sentAtMs: entry.sentAtMs }]
      : [],
  );
}

export function avatarFrameSubjects(
  runtime: RoomRuntime,
  instanceId: string,
  roundIds: string[],
  messageIds: string[],
) {
  const room = inspectStoredRoom(runtime);
  const now = Date.now();
  if (room?.instanceId !== instanceId || room.lastActivityAtMs + roomIdleMs <= now) return null;
  const active = readActiveMatch(runtime, room);
  const seats = readSeats(runtime, room, active, now);
  const latest = room.lastRound;
  const latestId = latest && ("roundId" in latest ? latest.roundId : latest.replay?.id);
  const messages = readMessages(runtime, messageIds);
  const activeSenders = new Set(seats.filter((seat) => seat.inRoom).map((seat) => seat.playerId));
  const chat =
    room.status === "playing"
      ? {
          matchId: room.roundId,
          phase: "playing" as const,
          messages: messages.filter(
            ({ senderId, sentAtMs }) =>
              activeSenders.has(senderId) ||
              (active &&
                Number.isSafeInteger(active.startedAtMs) &&
                active.startedAtMs > 0 &&
                sentAtMs > active.startedAtMs &&
                sentAtMs < now),
          ),
        }
      : latestId
        ? { matchId: latestId, phase: "finished" as const, messages }
        : null;
  const result =
    latestId && roundIds.includes(latestId) ? readPendingResult(runtime, room, latestId) : null;
  return { seats, result, chat };
}
