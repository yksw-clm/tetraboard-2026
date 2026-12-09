import { applyAction, type GomokuState } from "@tetraboard/gomoku";
import type { PuzzleAction, PuzzleBranch } from "../src";
import { placeStone } from "./board";
import { createVcfSearch, otherColor } from "./vcfSearch";

type Branch = PuzzleBranch<PuzzleAction<"gomoku">>;
type VcfRejection =
  | "not_playing"
  | "forbidden_rules_off"
  | "immediate_five"
  | "opponent_immediate_five"
  | "no_vcf"
  | "shorter_vcf"
  | "longer_vcf"
  | "multiple_wins"
  | "forbidden_reply"
  | "unplayable_solution";

export type GomokuAnalysis =
  | { kind: VcfRejection }
  | { kind: "puzzle"; solverMoves: 3; solution: Branch };

export function analyzeGomoku(initial: GomokuState): GomokuAnalysis {
  if (initial.status !== "playing") return { kind: "not_playing" };
  if (!initial.forbiddenRules) return { kind: "forbidden_rules_off" };
  const solver = initial.turn;
  const search = createVcfSearch(solver, initial.forbiddenRules);
  if (search.fives(initial.board, solver).length) return { kind: "immediate_five" };
  if (search.fives(initial.board, otherColor(solver)).length)
    return { kind: "opponent_immediate_five" };
  if (search.winningMoves(initial.board, 2).length) return { kind: "shorter_vcf" };
  if (!search.winningMoves(initial.board, 3).length)
    return { kind: search.winningMoves(initial.board, 4).length ? "longer_vcf" : "no_vcf" };
  const solverMoves = 3 as const;

  const steps: { move: Branch["move"]; replies: Branch["replies"] }[] = [];
  let state: GomokuState = initial;
  for (let remaining: number = solverMoves; remaining >= 1; remaining--) {
    const wins = search.winningMoves(state.board, remaining);
    // 最後の手番でも、五の代わりに四を打って勝てる別解がないことを確かめます。
    if (wins.length !== 1 || search.winningMoves(state.board, remaining + 1).length !== 1)
      return { kind: "multiple_wins" };
    const win = wins[0];
    if (win.kind === "unblockable") return { kind: "forbidden_reply" };
    const move = placeStone(win.move);
    const played = applyAction(state, move);
    if (!played.ok) return { kind: "unplayable_solution" };
    if (win.kind === "five") {
      if (
        remaining !== 1 ||
        played.state.result?.reason !== "five" ||
        played.state.result.winner !== solver
      ) {
        return { kind: "unplayable_solution" };
      }
      steps.push({ move, replies: [] });
      break;
    }
    const reply = placeStone(win.reply);
    const responded = applyAction(played.state, reply);
    if (!responded.ok || responded.state.turn !== solver) return { kind: "unplayable_solution" };
    steps.push({ move, replies: [reply] });
    state = responded.state;
  }
  const solution = steps.reduceRight<Branch[]>((next, step) => [{ ...step, next }], []);
  return { kind: "puzzle", solverMoves, solution: solution[0] };
}
