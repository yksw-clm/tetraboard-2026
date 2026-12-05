import { inspectStoredRoom, isHumanParticipant } from "../../adapters/room/state";
import type { MatchParticipantIdentityRecord } from "@tetraboard/context-record";
import { roomIdleMs } from "@tetraboard/context-room";
import { storedAccount } from "../../flows/accountSeats/seats";
import { pendingMatchPrefix } from "../../adapters/record/matchStore";
import {
  pendingShogiMatchPrefix,
  pendingStandardShogiMatchPrefix,
} from "../../adapters/record/shogiMatchStore";
import type { RoomRuntime } from "./runtime";

export function avatarFrameSubjects(runtime: RoomRuntime, instanceId: string, roundIds: string[]) {
  const room = inspectStoredRoom(runtime);
  const cutoff = Date.now();
  if (room?.instanceId !== instanceId || room.lastActivityAtMs + roomIdleMs <= cutoff) return null;
  const seats = room.players.flatMap((player) => {
    if (player.kind !== "human" || !isHumanParticipant(runtime, player)) return [];
    if (player.reconnectDeadline !== null && player.reconnectDeadline <= cutoff) return [];
    const accountId = storedAccount(runtime, player.id)?.accountId;
    return accountId ? [{ playerId: player.id, accountId }] : [];
  });
  const latest = room.lastRound;
  const roundId = latest && ("roundId" in latest ? latest.roundId : latest.replay?.id);
  if (!roundId || !roundIds.includes(roundId)) return { seats, result: null };
  const prefix =
    room.settings.game === "four-shogi"
      ? pendingShogiMatchPrefix
      : room.settings.game === "shogi"
        ? pendingStandardShogiMatchPrefix
        : pendingMatchPrefix;
  const pending = runtime.ctx.storage.kv.get<{
    record: MatchParticipantIdentityRecord & { instanceId: string; roomId: string };
  }>(prefix + roundId)?.record;
  if (pending?.id !== roundId || pending.instanceId !== instanceId) return { seats, result: null };
  const { id, roomId } = pending;
  const participants = pending.participants.map(
    (player): MatchParticipantIdentityRecord["participants"][number] => {
      const { id, name } = player;
      return player.kind === "human"
        ? { id, name, kind: player.kind, accountId: player.accountId, retired: player.retired }
        : { id, name, kind: player.kind };
    },
  );
  return { seats, result: { id, roomId, instanceId, participants } };
}
