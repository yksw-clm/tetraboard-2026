import { describe, expect, test } from "bun:test";
import { fourGomokuRules } from "@tetraboard/four-gomoku/rules";
import { fourReversiRules } from "@tetraboard/four-reversi/rules";
import { fourShogiRules } from "@tetraboard/four-shogi/rules";
import { gomokuRules } from "@tetraboard/gomoku/rules";
import { getCheckState, getLegalActions } from "@tetraboard/shogi";
import { shogiRules } from "@tetraboard/shogi/rules";
import {
  checkPuzzleMove,
  dailyPuzzleRules,
  startPuzzle,
  validatePuzzle,
  type DailyPuzzle,
  type DailyPuzzleGameId,
  type PuzzleAction,
  type PuzzleProgress,
  type PuzzleState,
} from "../src";
import {
  fourGomokuPuzzle,
  fourReversiPuzzle,
  fourShogiPuzzle,
  gomokuPuzzle,
  movePiece,
  placeStone,
  reversiPuzzle,
  shogiPuzzle,
} from "../samples";

function solve<Game extends DailyPuzzleGameId>(
  puzzle: DailyPuzzle<Game>,
  start: PuzzleProgress<Game> = startPuzzle(puzzle),
) {
  let progress = start;
  for (;;) {
    const [branch] = progress.branches;
    const result = checkPuzzleMove(puzzle, progress, branch.move);
    if (branch.next.length === 0) {
      expect(result.type).toBe("solved");
      if (result.type !== "solved") throw new Error("手順の最後でクリアできませんでした。");
      expect(result.replies.map(({ action }) => action)).toEqual([...branch.replies]);
      return result;
    }
    expect(result.type).toBe("continue");
    if (result.type !== "continue") throw new Error("次の手へ進めませんでした。");
    expect(result.replies.map(({ action }) => action)).toEqual([...branch.replies]);
    expect(result.progress.branches).toEqual(branch.next);
    progress = result.progress;
  }
}

function testSample<Game extends DailyPuzzleGameId>(
  puzzle: DailyPuzzle<Game>,
  wrong: PuzzleAction<NoInfer<Game>>,
  illegal: PuzzleAction<NoInfer<Game>>,
  checkGoal: (state: PuzzleState<NoInfer<Game>>) => void,
) {
  describe(puzzle.game, () => {
    test("見本とJSONで往復した問題を同じ手順で解ける", () => {
      expect(validatePuzzle(puzzle)).toEqual({ ok: true });
      const restored: DailyPuzzle<Game> = JSON.parse(JSON.stringify(puzzle));
      expect(validatePuzzle(restored)).toEqual({ ok: true });
      const solved = solve(puzzle);
      expect(solve(restored)).toEqual(solved);
      checkGoal(solved.state);
    });

    test("合法の不正解を盤面に反映して初期局面に戻し、再挑戦できる", () => {
      const before = structuredClone(puzzle.initialState);
      const start = startPuzzle(puzzle);
      const result = checkPuzzleMove(puzzle, start, wrong);
      expect(result.type).toBe("wrong");
      if (result.type !== "wrong") throw new Error("合法手が不正解として受理されませんでした。");
      expect(result.state.board).not.toEqual(before.board);
      expect(puzzle.initialState).toEqual(before);
      expect(result.progress).toEqual(startPuzzle(puzzle));
      checkGoal(solve(puzzle, result.progress).state);
    });

    test("違法手で進捗を変更しない", () => {
      const progress = startPuzzle(puzzle);
      const before = structuredClone(progress);
      expect(checkPuzzleMove(puzzle, progress, illegal)).toEqual({
        type: "illegal",
        reason: expect.any(String),
      });
      expect(progress).toEqual(before);
    });
  });
}

testSample(shogiPuzzle, movePiece("E9", "D8"), movePiece("C3", "D4"), (state) => {
  expect(shogiRules.getResult(state)).toEqual({ winner: "south", reason: "checkmate" });
  expect(state.moveNumber).toBe(3);
});

testSample(fourShogiPuzzle, movePiece("A9", "B8"), movePiece("I7", "G7"), (state) => {
  expect(state.mode).toBe("singles");
  expect(state.eliminations).toEqual([{ side: "east", reason: "checkmate", rank: 4, group: 1 }]);
  expect(fourShogiRules.getResult(state)).toBeNull();
});

testSample(reversiPuzzle, placeStone("A4"), placeStone("B4"), (state) => {
  expect(state.moveNumber).toBe(reversiPuzzle.initialState.moveNumber + 1);
});

testSample(fourReversiPuzzle, placeStone("A2"), placeStone("B1"), (state) => {
  expect(state.moveNumber).toBe(fourReversiPuzzle.initialState.moveNumber + 8);
  expect(state.board.flat()).not.toContain(null);
  const result = fourReversiRules.getResult(state);
  expect(result).toMatchObject({ mode: "singles", reason: "board_full" });
  if (result?.mode !== "singles") throw new Error("個人戦として終局しませんでした。");
  expect(result.standings.filter(({ rank }) => rank === 1)).toEqual([
    { color: "black", rank: 1, stoneCount: 17 },
  ]);
});

testSample(gomokuPuzzle, placeStone("B2"), placeStone("F8"), (state) => {
  expect(state.forbiddenRules).toBe(true);
  expect(gomokuRules.getResult(state)).toMatchObject({
    winner: "black",
    reason: "five",
    winningLines: [expect.arrayContaining([placeStone("E11").position])],
  });
});

testSample(fourGomokuPuzzle, placeStone("B2"), placeStone("G8"), (state) => {
  expect(state.mode).toBe("singles");
  expect(state.completedColors).toEqual(["black"]);
  expect(state.standings).toEqual([{ color: "black", rank: 1, reason: "five" }]);
  expect(state.moveNumber).toBe(fourGomokuPuzzle.initialState.moveNumber + 5);
  expect(fourGomokuRules.getResult(state)).toBeNull();
});

test("将棋の初手は王手で、相手の合法な応手は1手だけ", () => {
  const [branch] = shogiPuzzle.solution;
  const result = checkPuzzleMove(shogiPuzzle, startPuzzle(shogiPuzzle), branch.move);
  if (result.type !== "continue") throw new Error("将棋の応手がありませんでした。");
  expect(getCheckState(result.state).north).toBe(true);
  expect(getLegalActions(result.state)).toEqual([...branch.replies]);
  expect(result.replies[0]).toMatchObject({ seat: "north", action: branch.replies[0] });
  expect(result.replies[0].state).toEqual(result.progress.state);
  expect(shogiRules.getResult(result.state)).toBeNull();
  for (const move of getLegalActions(shogiPuzzle.initialState)) {
    const played = dailyPuzzleRules.shogi.play(shogiPuzzle.initialState, move);
    expect(played.ok && shogiRules.getResult(played.state)).not.toEqual({
      winner: "south",
      reason: "checkmate",
    });
  }
});

test("四人リバーシの応手は自動パス後の席で指し、最後の応手で終局する", () => {
  const puzzle = fourReversiPuzzle;
  expect(puzzle.initialState.board.flat().filter((cell) => cell === null)).toHaveLength(8);
  const result = checkPuzzleMove(puzzle, startPuzzle(puzzle), puzzle.solution[0].move);
  if (result.type !== "continue") throw new Error("黒の次の手番に進めませんでした。");
  expect(fourReversiRules.getTurn(result.state)).toBe("white");
  expect(result.replies.map(({ seat }) => seat)).toEqual(["white", "red", "blue"]);
  expect(result.replies.map(({ state }) => state.moveNumber)).toEqual([50, 51, 52]);
  expect(result.progress.state).toEqual(result.replies[2].state);

  const solved = solve(puzzle, result.progress);
  expect(solved.replies.map(({ seat }) => seat)).toEqual(["white", "red", "white"]);
  expect(solved.replies.slice(0, -1).every(({ state }) => state.status === "playing")).toBe(true);
  expect(solved.state).toEqual(solved.replies[2].state);
});

test("最初に戻すのは途中の不正解でも同じ", () => {
  const puzzle = gomokuPuzzle;
  const result = checkPuzzleMove(puzzle, startPuzzle(puzzle), puzzle.solution[0].move);
  if (result.type !== "continue") throw new Error("黒の次の手番に進めませんでした。");
  const wrong = checkPuzzleMove(puzzle, result.progress, placeStone("B2"));
  if (wrong.type !== "wrong") throw new Error("合法手が不正解として受理されませんでした。");
  expect(wrong.state.moveNumber).toBe(result.progress.state.moveNumber + 1);
  expect(wrong.progress).toEqual(startPuzzle(puzzle));
  expect(solve(puzzle, wrong.progress).state.result).toMatchObject({ winner: "black" });
});

test("応手前の局面では解く人の着手を拒否する", () => {
  const puzzle = shogiPuzzle;
  const progress = startPuzzle(puzzle);
  const [branch] = puzzle.solution;
  const result = checkPuzzleMove(puzzle, progress, branch.move);
  if (result.type !== "continue") throw new Error("将棋の応手がありませんでした。");
  expect(checkPuzzleMove(puzzle, { ...progress, state: result.state }, branch.replies[0])).toEqual({
    type: "illegal",
    reason: "not_your_turn",
  });
});

test("兄弟の枝にある2通りの五連はどちらもクリアになる", () => {
  const [first] = gomokuPuzzle.solution;
  const [second] = first.next;
  const puzzle: DailyPuzzle<"gomoku"> = {
    ...gomokuPuzzle,
    solution: [
      {
        ...first,
        next: [
          {
            ...second,
            replies: [placeStone("D1")],
            next: [
              { move: placeStone("E6"), replies: [], next: [] },
              { move: placeStone("E11"), replies: [], next: [] },
            ],
          },
        ],
      },
    ],
  };
  expect(validatePuzzle(puzzle)).toEqual({ ok: true });
  const one = checkPuzzleMove(puzzle, startPuzzle(puzzle), first.move);
  if (one.type !== "continue") throw new Error("1手目の応手がありませんでした。");
  const two = checkPuzzleMove(puzzle, one.progress, second.move);
  if (two.type !== "continue") throw new Error("2手目の応手がありませんでした。");
  for (const square of ["E6", "E11"]) {
    const result = checkPuzzleMove(puzzle, two.progress, placeStone(square));
    expect(result.type).toBe("solved");
    if (result.type !== "solved") throw new Error("五連でクリアできませんでした。");
    expect(gomokuRules.getResult(result.state)).toMatchObject({ winner: "black", reason: "five" });
  }
});
