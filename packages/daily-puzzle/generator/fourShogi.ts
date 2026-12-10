import {
  applyAction,
  getActiveSides,
  getCheckState,
  getLegalActions,
  type FourShogiAction,
  type FourShogiState,
  type Side,
} from "@tetraboard/four-shogi/game";
import type { PuzzleBranch } from "../src";
import type { DifficultyBounds } from "./shogiDifficulty";

export const fourShogiDifficultyBounds = {
  legalActions: [40, 220],
  checkingActions: [5, 23],
} as const satisfies DifficultyBounds;

export type FourShogiDifficulty = { legalActions: number; checkingActions: number };

type FourShogiRejection =
  | "not_playing"
  | "not_singles"
  | "turn_eliminated"
  | "no_mate_in_one"
  | "multiple_mates_in_one";

export type FourShogiAnalysis =
  | { kind: FourShogiRejection }
  | {
      kind: "puzzle";
      solution: PuzzleBranch<FourShogiAction>;
      mated: Side[];
      difficulty: FourShogiDifficulty;
    };

export function analyzeFourShogi(state: FourShogiState): FourShogiAnalysis {
  if (state.status !== "playing") return { kind: "not_playing" };
  if (state.mode !== "singles") return { kind: "not_singles" };
  const active = getActiveSides(state);
  if (!active.includes(state.turn)) return { kind: "turn_eliminated" };
  const opponents = active.filter((side) => side !== state.turn);
  const before = getCheckState(state);
  const legalActions = getLegalActions(state);
  let checkingActions = 0;
  let candidate: { move: FourShogiAction; mated: Side[] } | undefined;
  for (const move of legalActions) {
    const result = applyAction(state, state.turn, move);
    if (!result.ok) throw new Error(`Illegal Four Shogi candidate: ${result.reason}`);
    const mated = result.eliminations
      .filter(({ side, reason }) => side !== state.turn && reason === "checkmate")
      .map(({ side }) => side);
    const checks = getCheckState(result.state);
    if (opponents.some((side) => (!before[side] && checks[side]) || mated.includes(side)))
      checkingActions++;
    if (mated.length === 0) continue;
    if (candidate) return { kind: "multiple_mates_in_one" };
    candidate = { move, mated };
  }
  if (!candidate) return { kind: "no_mate_in_one" };
  return {
    kind: "puzzle",
    solution: { move: candidate.move, replies: [], next: [] },
    mated: candidate.mated,
    difficulty: { legalActions: legalActions.length, checkingActions },
  };
}
