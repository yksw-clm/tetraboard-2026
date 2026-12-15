import { fourShogiPractice, type PracticeMatch } from "./fourShogiPracticeGame.ts";
import { createFourShogiReplayFrame } from "../replay/fourShogiReplayV1.ts";
import { buildPracticeReplayFrames } from "./practiceReplay.ts";

const { applyCpuAction, applyHumanAction, initializePracticeMatch, resign } = fourShogiPractice;

export async function buildPracticeReplay(match: PracticeMatch, signal: AbortSignal) {
  const { id, humanSide, level, mode, startedAtMs, entry, endReported, state } = match;
  const initial = initializePracticeMatch(
    { id, humanSide, level, mode, startedAtMs, entry, endReported },
    state.players,
  );
  return buildPracticeReplayFrames(
    initial,
    match.events,
    (position, event) => {
      if (event.type === "eliminate") return resign(position);
      if (event.type !== "action") throw new Error("練習対局の棋譜に引分提案が含まれています。");
      const apply = event.side === humanSide ? applyHumanAction : applyCpuAction;
      return apply(position, event.action);
    },
    (position, transition) => ({
      ...createFourShogiReplayFrame(
        position.state,
        transition && {
          before: transition.before.state,
          event: transition.event,
        },
      ),
      eliminatedHands: position.eliminatedHands,
    }),
    signal,
  );
}
