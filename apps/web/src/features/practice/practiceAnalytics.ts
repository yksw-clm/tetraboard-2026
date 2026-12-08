import type { RoomMode } from "@tetraboard/protocol";
import type { FunnelEventInput, LocalCpuMatchEntry } from "@tetraboard/protocol/funnel-events";
import { gameCapacity, type GameId } from "@tetraboard/protocol/games";

export function practiceStartedEvent(match: {
  id: string;
  game: GameId;
  mode: RoomMode;
  level: 1 | 2;
  entry: LocalCpuMatchEntry;
}): Extract<FunnelEventInput, { name: "local_cpu_match_started" }> {
  return {
    name: "local_cpu_match_started",
    game: match.game,
    localMatchId: match.id,
    cpuLevel: match.level,
    entry: match.entry,
    mode: match.mode,
    cpus: gameCapacity(match.game) === 4 ? 3 : 1,
  };
}
