import { createFourShogiReplayFrame } from "../room/fourShogiReplayV1";
import {
  applyPracticeEvent,
  initializePracticeMatch,
  type PracticeMatch,
} from "./fourShogiPracticeGame";

export async function buildPracticeReplay(match: PracticeMatch, signal: AbortSignal) {
  const { id, humanSide, level, startedAtMs, entry, endReported } = match;
  let position = initializePracticeMatch(
    { id, humanSide, level, startedAtMs, entry, endReported },
    match.state.players,
  );
  const frames = [createFourShogiReplayFrame(position.state)];
  let sliceStarted = performance.now();
  for (const event of match.events) {
    const before = position.state;
    position = applyPracticeEvent(position, event);
    frames.push({
      ...createFourShogiReplayFrame(position.state, { before, event }),
      eliminatedHands: position.eliminatedHands,
    });
    if (performance.now() - sliceStarted >= 12) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      sliceStarted = performance.now();
    }
  }
  return frames;
}
