import { describe, expect, test } from "bun:test";
import { winningLines } from "@tetraboard/four-gomoku";
import { analyzeFourGomoku, createFourGomokuSolution } from "../generator/fourGomoku";
import { analyzeGomoku } from "../generator/gomoku";
import {
  checkPuzzleMove,
  startPuzzle,
  validatePuzzle,
  type DailyPuzzle,
  type PuzzleAction,
  type PuzzleBranch,
  type PuzzleProgress,
  type PuzzleState,
} from "../src";

type Game = "gomoku" | "four-gomoku";

async function readPuzzles<Id extends Game>(game: Id): Promise<DailyPuzzle<Id>[]> {
  return Bun.file(new URL(`../puzzles/${game}.json`, import.meta.url)).json();
}

function replayBranches<Id extends Game>(
  puzzle: DailyPuzzle<Id>,
  assertWon: (state: PuzzleState<NoInfer<Id>>) => void,
  progress: PuzzleProgress<NoInfer<Id>> = startPuzzle(puzzle),
): void {
  for (const branch of progress.branches) {
    const result = checkPuzzleMove(puzzle, progress, branch.move);
    if (branch.next.length === 0) {
      if (result.type !== "solved") throw new Error(`Expected solved, got ${result.type}`);
      assertWon(result.state);
    } else {
      if (result.type !== "continue") throw new Error(`Expected continue, got ${result.type}`);
      replayBranches(puzzle, assertWon, result.progress);
    }
  }
}

function countSolverMoves(branch: PuzzleBranch<PuzzleAction<"gomoku">>): number {
  if (branch.next.length === 0) {
    expect(branch.replies).toHaveLength(0);
    return 1;
  }
  expect(branch.replies).toHaveLength(1);
  expect(branch.next).toHaveLength(1);
  return 1 + countSolverMoves(branch.next[0]);
}

const gomoku = await readPuzzles("gomoku");
const fourGomoku = await readPuzzles("four-gomoku");

describe("generated gomoku puzzles", () => {
  test("contains 30 distinct boards", () => {
    expect(gomoku).toHaveLength(30);
    expect(new Set(gomoku.map((puzzle) => JSON.stringify(puzzle.initialState.board))).size).toBe(
      gomoku.length,
    );
  });

  for (const [index, puzzle] of gomoku.entries()) {
    test(`puzzle ${index + 1} has a unique shortest VCF and replays to five`, () => {
      expect(puzzle.game).toBe("gomoku");
      expect(validatePuzzle(puzzle)).toEqual({ ok: true });
      expect(puzzle.solution).toHaveLength(1);
      const analysis = analyzeGomoku(puzzle.initialState);
      if (analysis.kind !== "puzzle") throw new Error(analysis.kind);
      expect(countSolverMoves(puzzle.solution[0])).toBe(analysis.solverMoves);
      expect(analysis.solverMoves).toBe(3);
      expect(puzzle.solution).toEqual([analysis.solution]);

      replayBranches<"gomoku">(puzzle, (state) => {
        expect(state.result?.reason).toBe("five");
        expect(state.result?.winner).toBe(puzzle.seat);
      });
    });
  }
});

describe("generated four-gomoku puzzles", () => {
  test("contains 30 distinct singles boards", () => {
    expect(fourGomoku).toHaveLength(30);
    expect(
      new Set(fourGomoku.map((puzzle) => JSON.stringify(puzzle.initialState.board))).size,
    ).toBe(fourGomoku.length);
  });

  for (const [index, puzzle] of fourGomoku.entries()) {
    test(`puzzle ${index + 1} has one solution and at least three winning points`, () => {
      expect(puzzle.game).toBe("four-gomoku");
      expect(puzzle.initialState.mode).toBe("singles");
      expect(validatePuzzle(puzzle)).toEqual({ ok: true });
      const analysis = analyzeFourGomoku(puzzle.initialState);
      if (analysis.kind !== "puzzle") throw new Error(analysis.kind);
      expect(puzzle.solution).toEqual([createFourGomokuSolution(analysis)]);
      const result = checkPuzzleMove(puzzle, startPuzzle(puzzle), puzzle.solution[0].move);
      if (result.type !== "solved") throw new Error(`Expected solved, got ${result.type}`);
      const { board } = result.state;
      const winningPoints = board.flatMap((row, y) =>
        row.flatMap((cell, x) =>
          cell === null && winningLines(board, { x, y }, puzzle.seat, "singles").length > 0
            ? [{ x, y }]
            : [],
        ),
      );
      expect(winningPoints.length).toBeGreaterThanOrEqual(3);
      expect(winningPoints).toEqual(analysis.winningPoints);
    });
  }
});
