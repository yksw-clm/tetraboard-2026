import { createShogiReplayFrame } from "../room/standardShogiReplayV1";
import { shogiPractice, type ShogiPracticeMatch } from "./shogiPracticeGame";
import { applyShogiPracticeEvent } from "./shogiPracticeStorage";
import { buildPracticeReplayFrames } from "./practiceReplay";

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
