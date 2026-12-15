import { createShogiReplayFrame } from "../replay/standardShogiReplayV1.ts";
import { shogiPractice, type ShogiPracticeMatch } from "./shogiPracticeGame.ts";
import { applyShogiPracticeEvent } from "./shogiPracticeStorage.ts";
import { buildPracticeReplayFrames } from "./practiceReplay.ts";

export function buildShogiPracticeReplay(match: ShogiPracticeMatch, signal: AbortSignal) {
  const { id, humanSide, level, mode, startedAtMs, entry, endReported, state } = match;
  return buildPracticeReplayFrames(
    shogiPractice.initializePracticeMatch(
      { id, humanSide, level, mode, startedAtMs, entry, endReported },
      state.players,
    ),
    match.events,
    (position, event) => applyShogiPracticeEvent(position, event),
    (position, transition) =>
      createShogiReplayFrame(
        position.state,
        transition && {
          before: transition.before.state,
          event: transition.event,
        },
      ),
    signal,
  );
}
