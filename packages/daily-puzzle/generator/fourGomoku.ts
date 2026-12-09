import {
  teamForColor,
  winningLines,
  type FourGomokuState,
  type Position,
} from "@tetraboard/four-gomoku";
import type { PuzzleAction, PuzzleBranch } from "../src";
import { comparePoints, placeOnBoard, placeStone, scanFiveWindows } from "./board";

type FourGomokuRejection =
  | "not_playing"
  | "fewer_than_four_players"
  | "immediate_five"
  | "no_candidate"
  | "opponent_threat"
  | "multiple_candidates";

export type FourGomokuAnalysis =
  | { kind: FourGomokuRejection }
  | { kind: "puzzle"; move: Position; winningPoints: Position[] };

export function analyzeFourGomoku(state: FourGomokuState, threshold = 3): FourGomokuAnalysis {
  if (state.status !== "playing") return { kind: "not_playing" };
  const { mode, turn, board } = state;
  if (mode === "singles" && (state.eliminatedColors.length || state.completedColors.length))
    return { kind: "fewer_than_four_players" };

  const sideOf = mode === "singles" ? (color: typeof turn) => color : teamForColor;
  const solver = sideOf(turn);
  const potential = new Map<Position, Set<Position>>();
  const opponentWindows: Position[][] = [];
  let immediateFive = false;

  // 味方の石が3個ある窓の空点2つを、初手とその完成点の組として拾います。
  scanFiveWindows(board, sideOf, (side, empty) => {
    if (side !== solver) {
      if (empty.length <= (mode === "singles" ? 1 : 2)) opponentWindows.push(empty);
      return;
    }
    if (empty.length === 1) immediateFive = true;
    if (empty.length !== 2) return;
    for (const [move, end] of [empty, [empty[1], empty[0]]]) {
      const ends = potential.get(move) ?? new Set<Position>();
      ends.add(end);
      potential.set(move, ends);
    }
  });

  if (immediateFive) return { kind: "immediate_five" };
  let candidate: Extract<FourGomokuAnalysis, { kind: "puzzle" }> | undefined;
  let hasUnsafeCandidate = false;
  for (const [move, ends] of potential) {
    if (ends.size < threshold) continue;
    const placed = placeOnBoard(board, move, turn);
    const winningPoints = [...ends].filter(
      (end) => winningLines(placed, end, turn, mode).length > 0,
    );
    if (winningPoints.length < threshold) continue;
    // 相手が先に五を作れる窓は、初手で全て塞ぐ必要があります。
    if (opponentWindows.some((window) => !window.includes(move))) {
      hasUnsafeCandidate = true;
      continue;
    }
    if (candidate) return { kind: "multiple_candidates" };
    candidate = {
      kind: "puzzle",
      move: { ...move },
      winningPoints: winningPoints.sort(comparePoints).map((point) => ({ ...point })),
    };
  }
  return candidate ?? { kind: hasUnsafeCandidate ? "opponent_threat" : "no_candidate" };
}

export function createFourGomokuSolution({
  move,
}: Extract<FourGomokuAnalysis, { kind: "puzzle" }>): PuzzleBranch<PuzzleAction<"four-gomoku">> {
  return { move: placeStone(move), replies: [], next: [] };
}
