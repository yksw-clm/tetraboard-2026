import {
  forbiddenReasons,
  winningLines,
  type Board,
  type Color,
  type GomokuState,
  type Position,
} from "@tetraboard/gomoku";
import { comparePoints, placeOnBoard, scanFiveWindows } from "./board";

type Patterns = { fives: Position[]; fourMoves: Position[] };
type VcfMove =
  | { kind: "five"; move: Position }
  | { kind: "unblockable"; move: Position }
  | { kind: "four"; move: Position; reply: Position };

export function otherColor(color: Color): Color {
  return color === "black" ? "white" : "black";
}

function findPatterns(board: Board, forbiddenRules: boolean): Record<Color, Patterns> {
  const fiveCandidates = { black: new Set<Position>(), white: new Set<Position>() };
  const fourCandidates = { black: new Set<Position>(), white: new Set<Position>() };
  scanFiveWindows(
    board,
    (color) => color,
    (color, empty) => {
      if (empty.length === 1) fiveCandidates[color].add(empty[0]);
      if (empty.length === 2) {
        fourCandidates[color].add(empty[0]);
        fourCandidates[color].add(empty[1]);
      }
    },
  );
  function forColor(color: Color): Patterns {
    return {
      fives: [...fiveCandidates[color]]
        .filter((point) => winningLines(board, point, color, forbiddenRules).length > 0)
        .sort(comparePoints),
      fourMoves: [...fourCandidates[color]].sort(comparePoints),
    };
  }
  return { black: forColor("black"), white: forColor("white") };
}

export function fivePoints(state: GomokuState, color: Color): Position[] {
  return findPatterns(state.board, state.forbiddenRules)[color].fives.map((point) => ({
    ...point,
  }));
}

function boardKey(board: Board): string {
  return board.map((row) => row.map((cell) => cell?.[0] ?? ".").join("")).join("");
}

export function createVcfSearch(solver: Color, forbiddenRules: boolean) {
  const defender = otherColor(solver);
  const positions = new Map<
    string,
    { patterns: Record<Color, Patterns>; byRemaining: Map<number, VcfMove[]> }
  >();
  function inspect(board: Board) {
    const key = boardKey(board);
    let position = positions.get(key);
    if (!position) {
      position = { patterns: findPatterns(board, forbiddenRules), byRemaining: new Map() };
      positions.set(key, position);
    }
    return position;
  }

  function isForbidden(board: Board, color: Color, move: Position): boolean {
    return forbiddenRules && color === "black" && forbiddenReasons(board, move).length > 0;
  }

  function winningMoves(board: Board, remaining: number): VcfMove[] {
    const { patterns, byRemaining } = inspect(board);
    const cached = byRemaining.get(remaining);
    if (cached) return cached;
    const attack = patterns[solver];
    const threats = patterns[defender].fives;
    const wins: VcfMove[] = attack.fives.map((move) => ({ kind: "five", move }));
    if (remaining > 1 && threats.length < 2) {
      for (const move of attack.fourMoves) {
        if (attack.fives.includes(move) || (threats.length === 1 && move !== threats[0])) continue;
        const placed = placeOnBoard(board, move, solver);
        const fives = inspect(placed).patterns[solver].fives;
        if (fives.length === 0 || isForbidden(board, solver, move)) continue;
        const reply = fives[0];
        if (isForbidden(placed, defender, reply)) {
          wins.push({ kind: "unblockable", move });
        } else if (
          fives.length >= 2 ||
          (remaining > 2 && canWin(placeOnBoard(placed, reply, defender), remaining - 1))
        ) {
          wins.push({ kind: "four", move, reply });
        }
      }
    }
    byRemaining.set(remaining, wins);
    return wins;
  }

  function canWin(board: Board, remaining: number): boolean {
    return (
      inspect(board).patterns[solver].fives.length > 0 || winningMoves(board, remaining).length > 0
    );
  }

  return {
    fives: (board: Board, color: Color) => inspect(board).patterns[color].fives,
    winningMoves,
  };
}
