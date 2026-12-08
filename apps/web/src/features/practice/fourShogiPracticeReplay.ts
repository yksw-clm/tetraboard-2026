import type { PracticeMatch } from "./fourShogiPracticeGame";
import { createFourShogiReplayFrame } from "../room/fourShogiReplayV1";
import { practiceGames } from "./practiceGames";

const { applyCpuAction, applyHumanAction, initializePracticeMatch, resign } =
  practiceGames["four-shogi"];

export async function buildPracticeReplay(match: PracticeMatch, signal: AbortSignal) {
  const { id, humanSide, level, startedAtMs, entry, endReported, state } = match;
  let position = initializePracticeMatch(
    { id, humanSide, level, startedAtMs, entry, endReported },
    {
      mode: state.mode,
      threePlayerAttackProhibited: state.threePlayerAttackProhibited,
      players: state.players,
    },
  );
  const frames = [createFourShogiReplayFrame(position.state)];
  let sliceStarted = performance.now();
  for (const event of match.events) {
    const before = position.state;
    if (event.type === "action") {
      const apply = event.side === humanSide ? applyHumanAction : applyCpuAction;
      position = apply(position, event.action);
    } else if (event.type === "eliminate") {
      position = resign(position);
    } else {
      throw new Error("練習対局の棋譜に引分提案が含まれています。");
    }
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
