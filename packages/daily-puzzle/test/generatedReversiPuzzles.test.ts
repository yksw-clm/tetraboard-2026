import { describe, expect, test } from "bun:test";
import { applyAction, chooseCpuMove, getLegalMoves } from "@tetraboard/reversi";
import { placeStone } from "../generator/board";
import { analyzeReversi, countEmptySquares } from "../generator/reversi";
import { checkPuzzleMove, startPuzzle, validatePuzzle, type DailyPuzzle } from "../src";

const reversi: DailyPuzzle<"reversi">[] = await Bun.file(
  new URL("../puzzles/reversi.json", import.meta.url),
).json();

describe("generated Reversi puzzles", () => {
  test("contains 30 distinct boards", () => {
    expect(reversi).toHaveLength(30);
    expect(
      new Set(reversi.map(({ initialState }) => JSON.stringify(initialState.board))).size,
    ).toBe(30);
  });

  for (const [index, puzzle] of reversi.entries()) {
    test(`puzzle ${index + 1} has a unique best move and solves immediately`, () => {
      expect(puzzle.game).toBe("reversi");
      expect(puzzle.initialState.status).toBe("playing");
      expect(puzzle.initialState.eliminatedColors).toHaveLength(0);
      expect(validatePuzzle(puzzle)).toEqual({ ok: true });

      const empties = countEmptySquares(puzzle.initialState.board);
      expect(empties).toBeGreaterThanOrEqual(10);
      expect(empties).toBeLessThanOrEqual(14);
      const positions = getLegalMoves(puzzle.initialState);
      expect(positions.length).toBeGreaterThanOrEqual(5);
      expect(positions.length).toBeLessThanOrEqual(9);
      expect(puzzle.solution).toHaveLength(1);
      const { move, replies, next } = puzzle.solution[0];
      expect(replies).toHaveLength(0);
      expect(next).toHaveLength(0);

      const greedy = positions
        .map((position) => {
          const result = applyAction(puzzle.initialState, placeStone(position));
          if (!result.ok) throw new Error(result.reason);
          return { position, count: result.flipped.length };
        })
        .reduce((best, candidate) => (candidate.count > best.count ? candidate : best));
      expect(move.position).not.toEqual(greedy.position);
      expect(move.position).not.toEqual(chooseCpuMove(puzzle.initialState, 2));

      const analysis = analyzeReversi(puzzle.initialState);
      if (analysis.kind !== "puzzle") throw new Error(analysis.kind);
      expect(puzzle.solution).toEqual([analysis.solution]);
      expect(checkPuzzleMove(puzzle, startPuzzle(puzzle), move).type).toBe("solved");
    });
  }
});
