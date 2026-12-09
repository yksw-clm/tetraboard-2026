import type { GameId, RoomFor } from "@tetraboard/protocol";
import type { PlayingFor, ProgressFor } from "./gameProgress";
import type { RoomOperation } from "./ports";
import { rematchPlayers } from "./rematch";

export function applyProgress<G extends GameId>(
  op: RoomOperation,
  result: ProgressFor<G>,
): RoomFor<G> | null {
  switch (result.kind) {
    case "rejected":
      throw new Error(`Rejected progress: ${result.error}`);
    case "unchanged":
      return result.room;
    case "playing":
      return finishPlaying(op, result.room, result.room.lastActivityAtMs);
    case "finished":
      op.state.finishTournament(result.room);
      op.effects.push(...op.state.endMatchUsage("completed", result.at, result.game));
      return op.game(result.room).finish(result, (players, at) => rematchPlayers(op, players, at));
  }
}

export function finishPlaying<G extends GameId>(
  op: RoomOperation,
  room: PlayingFor<G>,
  at: number,
): RoomFor<G> | null {
  const result = op.game(room).finishPlaying?.(room, at);
  return result ? applyProgress(op, result) : room;
}
