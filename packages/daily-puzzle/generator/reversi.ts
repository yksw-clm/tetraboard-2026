import {
  applyAction,
  chooseCpuMove,
  getLegalMoves,
  type Color,
  type Position,
  type ReversiState,
} from "@tetraboard/reversi";
import type { PuzzleAction, PuzzleBranch } from "../src";
import { placeStone } from "./board";
import { findBestReversiMoves } from "./reversiSolver";

export type ReversiAnalysis =
  | {
      kind:
        | "not_playing"
        | "eliminated"
        | "empties_out_of_range"
        | "too_few_moves"
        | "too_many_moves"
        | "multiple_best_moves"
        | "greedy_finds_answer"
        | "cpu_finds_answer";
    }
  | {
      kind: "puzzle";
      solution: PuzzleBranch<PuzzleAction<"reversi">>;
      empties: number;
      legalMoves: number;
      bestDiff: number;
      secondDiff: number;
      finalCounts: Record<Color, number>;
    };

export function countEmptySquares(board: ReversiState["board"]): number {
  let empty = 0;
  for (const row of board) for (const cell of row) if (cell === null) empty++;
  return empty;
}

function greedyMove(state: ReversiState, positions: readonly Position[]): Position {
  let best = positions[0];
  let mostFlipped = -1;
  for (const position of positions) {
    const result = applyAction(state, placeStone(position));
    if (!result.ok) throw new Error(`Illegal Reversi move: ${result.reason}`);
    if (result.flipped.length > mostFlipped) {
      best = position;
      mostFlipped = result.flipped.length;
    }
  }
  return best;
}

function samePosition(a: Position, b: Position | null): boolean {
  return a.x === b?.x && a.y === b.y;
}

export function analyzeReversi(state: ReversiState): ReversiAnalysis {
  if (state.status !== "playing") return { kind: "not_playing" };
  if (state.eliminatedColors.length !== 0) return { kind: "eliminated" };
  const empties = countEmptySquares(state.board);
  if (empties < 10 || empties > 14) return { kind: "empties_out_of_range" };

  const positions = getLegalMoves(state);
  if (positions.length < 5) return { kind: "too_few_moves" };
  if (positions.length > 9) return { kind: "too_many_moves" };

  const {
    moves: [best, second],
    finalCounts,
  } = findBestReversiMoves(state, positions);
  if (best.diff === second.diff) return { kind: "multiple_best_moves" };
  if (samePosition(best.position, greedyMove(state, positions)))
    return { kind: "greedy_finds_answer" };
  if (samePosition(best.position, chooseCpuMove(state, 2))) return { kind: "cpu_finds_answer" };

  return {
    kind: "puzzle",
    solution: { move: placeStone(best.position), replies: [], next: [] },
    empties,
    legalMoves: positions.length,
    bestDiff: best.diff,
    secondDiff: second.diff,
    finalCounts: finalCounts(best),
  };
}
