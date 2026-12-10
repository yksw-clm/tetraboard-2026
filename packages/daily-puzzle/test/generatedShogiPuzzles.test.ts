import { describe, expect, test } from "bun:test";
import {
  createInitialState as createFourShogi,
  getLegalActions as getFourShogiActions,
} from "@tetraboard/four-shogi/game";
import {
  createInitialState as createShogi,
  getLegalActions as getShogiActions,
} from "@tetraboard/shogi";
import { analyzeFourShogi, fourShogiDifficultyBounds } from "../generator/fourShogi";
import { analyzeShogi, shogiDifficultyBounds } from "../generator/shogi";
import {
  checkPuzzleMove,
  dailyPuzzleRules,
  startPuzzle,
  validatePuzzle,
  type DailyPuzzle,
  type PuzzleAction,
  type PuzzleProgress,
} from "../src";

type Game = "shogi" | "four-shogi";

async function readPuzzles<Id extends Game>(game: Id): Promise<DailyPuzzle<Id>[]> {
  return Bun.file(new URL(`../puzzles/${game}.json`, import.meta.url)).json();
}

function expectDistinctBoards<Id extends Game>(puzzles: readonly DailyPuzzle<Id>[]): void {
  expect(puzzles).toHaveLength(30);
  const keys = puzzles.map(({ initialState: { board } }) =>
    JSON.stringify(
      board.map((row) =>
        row.map((piece) => (piece ? [piece.side, piece.kind, piece.promoted] : null)),
      ),
    ),
  );
  expect(new Set(keys).size).toBe(30);
}

function expectInRange(value: number, [minimum, maximum]: readonly [number, number]): void {
  expect(value).toBeGreaterThanOrEqual(minimum);
  expect(value).toBeLessThanOrEqual(maximum);
}

function expectWrongMoves<Id extends Game>(
  puzzle: DailyPuzzle<Id>,
  progress: PuzzleProgress<NoInfer<Id>>,
  legalActions: readonly PuzzleAction<NoInfer<Id>>[],
): void {
  const { actionKey } = dailyPuzzleRules[puzzle.game];
  expect(progress.branches).toHaveLength(1);
  const correct = actionKey(progress.branches[0].move);
  expect(legalActions.some((action) => actionKey(action) === correct)).toBe(true);
  for (const action of legalActions) {
    if (actionKey(action) === correct) continue;
    expect(checkPuzzleMove(puzzle, progress, action).type).toBe("wrong");
  }
}

const shogi = await readPuzzles("shogi");
const fourShogi = await readPuzzles("four-shogi");

describe("generated Shogi puzzles", () => {
  test("contains 30 distinct boards", () => {
    expectDistinctBoards(shogi);
  });

  for (const [index, puzzle] of shogi.entries()) {
    test(`puzzle ${index + 1} has a unique mate in three and marks other legal moves wrong`, () => {
      expect(puzzle.game).toBe("shogi");
      expect(puzzle.initialState.players).toEqual({ south: "s", north: "n" });
      expect(puzzle.initialState.repetitions).toEqual({});
      expect(validatePuzzle(puzzle)).toEqual({ ok: true });

      const analysis = analyzeShogi(puzzle.initialState);
      if (analysis.kind !== "puzzle") throw new Error(analysis.kind);
      expectInRange(analysis.difficulty.legalActions, shogiDifficultyBounds.legalActions);
      expectInRange(analysis.difficulty.checkingActions, shogiDifficultyBounds.checkingActions);
      expectInRange(analysis.difficulty.replies, shogiDifficultyBounds.replies);
      expect(puzzle.solution).toEqual([analysis.solution]);
      const restored = {
        ...puzzle.initialState,
        players: { south: "player-one", north: "player-two" },
        repetitions: createShogi(puzzle.initialState).repetitions,
      };
      expect(validatePuzzle({ ...puzzle, initialState: restored })).toEqual({ ok: true });
      expect(analyzeShogi(restored)).toEqual(analysis);

      const progress = startPuzzle(puzzle);
      expectWrongMoves(puzzle, progress, getShogiActions(progress.state));
      const first = checkPuzzleMove(puzzle, progress, puzzle.solution[0].move);
      if (first.type !== "continue") throw new Error(`Expected continue, got ${first.type}`);
      expect(first.replies).toHaveLength(1);

      expectWrongMoves(puzzle, first.progress, getShogiActions(first.progress.state));
      const last = checkPuzzleMove(puzzle, first.progress, first.progress.branches[0].move);
      if (last.type !== "solved") throw new Error(`Expected solved, got ${last.type}`);
      expect(last.replies).toHaveLength(0);
      expect(last.state.result).toEqual({ winner: puzzle.seat, reason: "checkmate" });
    });
  }
});

describe("generated Four Shogi puzzles", () => {
  test("contains 30 distinct boards", () => {
    expectDistinctBoards(fourShogi);
  });

  for (const [index, puzzle] of fourShogi.entries()) {
    test(`puzzle ${index + 1} has one immediate mate and marks other legal moves wrong`, () => {
      expect(puzzle.game).toBe("four-shogi");
      expect(puzzle.initialState.mode).toBe("singles");
      expect(puzzle.initialState.threePlayerAttackProhibited).toBe(true);
      expect(puzzle.initialState.players).toEqual({ south: "s", west: "w", north: "n", east: "e" });
      expect(puzzle.initialState.repetitions).toEqual({});
      expect(validatePuzzle(puzzle)).toEqual({ ok: true });

      const analysis = analyzeFourShogi(puzzle.initialState);
      if (analysis.kind !== "puzzle") throw new Error(analysis.kind);
      expectInRange(analysis.difficulty.legalActions, fourShogiDifficultyBounds.legalActions);
      expectInRange(analysis.difficulty.checkingActions, fourShogiDifficultyBounds.checkingActions);
      expect(puzzle.solution).toEqual([analysis.solution]);
      const restored = {
        ...puzzle.initialState,
        players: {
          south: "player-one",
          west: "player-two",
          north: "player-three",
          east: "player-four",
        },
        repetitions: createFourShogi(puzzle.initialState).repetitions,
      };
      expect(validatePuzzle({ ...puzzle, initialState: restored })).toEqual({ ok: true });
      expect(analyzeFourShogi(restored)).toEqual(analysis);

      const progress = startPuzzle(puzzle);
      expectWrongMoves(puzzle, progress, getFourShogiActions(progress.state));
      const result = checkPuzzleMove(puzzle, progress, puzzle.solution[0].move);
      if (result.type !== "solved") throw new Error(`Expected solved, got ${result.type}`);
      expect(result.replies).toHaveLength(0);
      const newlyMated = result.state.eliminations
        .slice(puzzle.initialState.eliminations.length)
        .filter(({ reason }) => reason === "checkmate")
        .map(({ side }) => side);
      expect(newlyMated).not.toContain(puzzle.seat);
      expect(newlyMated.length).toBeGreaterThan(0);
      expect(newlyMated).toEqual(analysis.mated);
    });
  }
});
