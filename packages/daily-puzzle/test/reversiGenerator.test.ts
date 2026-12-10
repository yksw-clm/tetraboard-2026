import { expect, test } from "bun:test";
import {
  applyAction as applyReversi,
  createInitialState as createReversi,
  eliminateColor as eliminateReversiColor,
  getLegalMoves as getReversiMoves,
  type Cell as ReversiCell,
  type Color as ReversiColor,
  type Position,
  type ReversiState,
} from "@tetraboard/reversi";
import { placeStone as placeAt } from "../generator/board";
import { analyzeReversi, countEmptySquares } from "../generator/reversi";
import { selfPlayReversi } from "../generator/reversiSelfPlay";
import { findBestReversiMoves, solveReversi } from "../generator/reversiSolver";
import { createRandom } from "../generator/selfPlay";

test("self-play visits the initial position and stops when the visitor returns false", () => {
  const visited: number[] = [];
  selfPlayReversi(createRandom(323), (state) => {
    expect(state.eliminatedColors).toEqual([]);
    expect(countEmptySquares(state.board)).toBe(60 - state.moveNumber);
    visited.push(state.moveNumber);
    if (state.moveNumber === 2) return false;
  });
  expect(visited).toEqual([0, 1, 2]);
});

type EndgameCoverage = { pass: boolean; earlyFinish: boolean };
type ReversiEndgame = { diff: number; counts: Record<ReversiColor, number> };

function engineEndgame(
  state: ReversiState,
  solver: ReversiColor,
  coverage: EndgameCoverage,
): ReversiEndgame {
  if (state.status === "finished") {
    if (state.result.reason === "all_passed" && countEmptySquares(state.board) > 0) {
      coverage.earlyFinish = true;
    }
    const counts = state.result.stoneCounts;
    return { diff: counts[solver] - counts[solver === "black" ? "white" : "black"], counts };
  }
  const maximize = state.turn === solver;
  return getReversiMoves(state)
    .map((position) => engineEndgame(playReversiMove(state, position, coverage), solver, coverage))
    .reduce((best, next) =>
      (maximize ? next.diff > best.diff : next.diff < best.diff) ? next : best,
    );
}

function playReversiMove(state: ReversiState, position: Position, coverage: EndgameCoverage) {
  const result = applyReversi(state, placeAt(position));
  if (!result.ok) throw new Error(result.reason);
  if (result.state.status === "playing" && result.passedColors.length > 0) coverage.pass = true;
  return result.state;
}

test("matches every root score from engine-only minimax across 36 seeded endgames", () => {
  const random = createRandom(323);
  const coverage = { pass: false, earlyFinish: false };
  let checked = 0;
  for (let game = 0; game < 12; game++) {
    selfPlayReversi(
      random,
      (state) => {
        const empties = countEmptySquares(state.board);
        if (empties > 8) return;
        if (empties < 6) return false;

        const { moves, finalCounts } = solveReversi(state);
        const expected = getReversiMoves(state).map((position) => ({
          position,
          ...engineEndgame(playReversiMove(state, position, coverage), state.turn, coverage),
        }));
        expect(moves).toEqual(expected.map(({ position, diff }) => ({ position, diff })));
        const top = findBestReversiMoves(state, getReversiMoves(state));
        expect(top.moves.map(({ diff }) => diff)).toEqual(
          expected
            .map(({ diff }) => diff)
            .sort((a, b) => b - a)
            .slice(0, 2),
        );
        for (const move of top.moves) expect(moves).toContainEqual(move);
        for (const [index, move] of moves.entries()) {
          expect(finalCounts(move)).toEqual(expected[index].counts);
        }
        checked++;
        if (empties === 6) return false;
      },
      1,
    );
  }
  expect(checked).toBe(36);
  expect(coverage).toEqual({ pass: true, earlyFinish: true });
});

test("Reversi analysis rejects openings and positions ended by elimination", () => {
  const initial = createReversi();
  expect(analyzeReversi(initial)).toEqual({ kind: "empties_out_of_range" });
  const eliminated = eliminateReversiColor(initial, "white");
  if (!eliminated.ok) throw new Error(eliminated.reason);
  expect(analyzeReversi(eliminated.state)).toEqual({ kind: "not_playing" });
});

const reversiCells: Record<string, ReversiCell> = { ".": null, K: "black", W: "white" };

test.each([
  [
    "too_few_moves",
    "white",
    [
      "KKKKWKKK",
      "KKKW..WW",
      "WKWKKKWW",
      "WWKWKWWW",
      "W.WKKWWW",
      "...WKWWW",
      "...WK.WW",
      "...WKKKW",
    ],
  ],
  [
    "too_many_moves",
    "white",
    [
      "..WWWWWW",
      "..KWKKWW",
      "W.KKKK.W",
      "W.WKWKWW",
      "WKKWKWKW",
      ".KKWWK.W",
      "KW.K..KW",
      "WWWWWW.K",
    ],
  ],
  [
    "multiple_best_moves",
    "black",
    [
      "KKKKWKKK",
      "KKKWW.WW",
      "WKWKKWWW",
      "WWKWKWWW",
      "W.WKKWWW",
      "...WKWWW",
      "...WK.WW",
      "...WKKKW",
    ],
  ],
  [
    "greedy_finds_answer",
    "black",
    [
      "WKWWKKWW",
      "WW.W.KWW",
      "WKWWKKWW",
      "WWKWKWWW",
      "WWKKWKWW",
      "...KKWK.",
      "....KKWK",
      "...W.KKW",
    ],
  ],
  [
    "cpu_finds_answer",
    "white",
    [
      "..KKKKKK",
      "....KWKK",
      "KKKKKKKK",
      "KKWWKKKK",
      "KWKWKW.K",
      "KWWKW...",
      "KKKWK...",
      "KKKKKKKK",
    ],
  ],
] as const)("Reversi analysis rejects %s", (kind, turn, rows) => {
  const board = rows.map((row) => Array.from(row, (symbol) => reversiCells[symbol]));
  const state: ReversiState = {
    ...createReversi(),
    board,
    turn,
    status: "playing",
    result: null,
    moveNumber: 60 - countEmptySquares(board),
  };
  expect(analyzeReversi(state)).toEqual({ kind });
});
