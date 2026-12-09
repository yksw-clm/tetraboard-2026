import { expect, test } from "bun:test";
import { checkPuzzleMove, dailyPuzzleRules, startPuzzle, validatePuzzle } from "../src";
import { movePiece, reversiPuzzle, shogiPuzzle } from "../samples";

test("最初の局面の違法な正解手を弾く", () => {
  const [branch] = shogiPuzzle.solution;
  const puzzle = { ...shogiPuzzle, solution: [{ ...branch, move: movePiece("C3", "D4") }] };
  expect(validatePuzzle(puzzle)).toEqual({ ok: false, path: [0], reason: "invalid_movement" });
});

test("入れ子の違法な正解手の位置を返す", () => {
  const [branch] = shogiPuzzle.solution;
  const [next] = branch.next;
  const puzzle = {
    ...shogiPuzzle,
    solution: [{ ...branch, next: [{ ...next, move: movePiece("D5", "E6") }] }],
  };
  expect(validatePuzzle(puzzle)).toEqual({ ok: false, path: [0, 0], reason: "invalid_movement" });
});

test("自動で指せない応手を弾き、未検証のまま進めると例外を返す", () => {
  const [branch] = shogiPuzzle.solution;
  const puzzle = { ...shogiPuzzle, solution: [{ ...branch, replies: [branch.move] }] };
  expect(validatePuzzle(puzzle)).toEqual({ ok: false, path: [0], reason: "replies[0]: no_piece" });
  expect(() => checkPuzzleMove(puzzle, startPuzzle(puzzle), branch.move)).toThrow(
    "replies[0]: no_piece",
  );
});

test("解く人に手番が戻った後の自動応手を弾く", () => {
  const [branch] = shogiPuzzle.solution;
  const [next] = branch.next;
  const puzzle = {
    ...shogiPuzzle,
    solution: [{ ...branch, replies: [...branch.replies, next.move], next: [] }],
  };
  expect(validatePuzzle(puzzle)).toEqual({
    ok: false,
    path: [0],
    reason: "replies[1]: solver_turn",
  });
  expect(() => checkPuzzleMove(puzzle, startPuzzle(puzzle), branch.move)).toThrow(
    "replies[1]: solver_turn",
  );
});

test("終局後の自動応手を弾く", () => {
  const [branch] = shogiPuzzle.solution;
  const [next] = branch.next;
  const puzzle = {
    ...shogiPuzzle,
    solution: [{ ...branch, next: [{ ...next, replies: [branch.replies[0]] }] }],
  };
  expect(validatePuzzle(puzzle)).toEqual({
    ok: false,
    path: [0, 0],
    reason: "replies[0]: game_finished",
  });
  const first = checkPuzzleMove(shogiPuzzle, startPuzzle(shogiPuzzle), branch.move);
  if (first.type !== "continue") throw new Error("将棋の応手がありませんでした。");
  const solved = checkPuzzleMove(shogiPuzzle, first.progress, next.move);
  if (solved.type !== "solved") throw new Error("詰みでクリアできませんでした。");
  expect(dailyPuzzleRules.shogi.play(solved.state, next.move)).toEqual({
    ok: false,
    reason: "game_finished",
  });
});

test("応手後も次の枝があり、手番が解く人に戻らなければ弾く", () => {
  const [branch] = shogiPuzzle.solution;
  const puzzle = { ...shogiPuzzle, solution: [{ ...branch, replies: [] }] };
  expect(validatePuzzle(puzzle)).toEqual({ ok: false, path: [0], reason: "not_your_turn" });
});

test("同じ手の兄弟の枝を弾く", () => {
  const [branch] = reversiPuzzle.solution;
  const puzzle = { ...reversiPuzzle, solution: [branch, structuredClone(branch)] };
  expect(validatePuzzle(puzzle)).toEqual({ ok: false, path: [1], reason: "duplicate_move" });
});

test("空の解答を弾く", () => {
  expect(validatePuzzle({ ...shogiPuzzle, solution: [] })).toEqual({
    ok: false,
    path: [],
    reason: "empty_solution",
  });
});

test("最初の手番が解く人の席と違えば弾く", () => {
  expect(validatePuzzle({ ...shogiPuzzle, seat: "north" })).toEqual({
    ok: false,
    path: [],
    reason: "not_your_turn",
  });
});

test("将棋系のキーは移動元・移動先・成りと打ち駒の種類・打つ先を区別する", () => {
  const rook = { type: "dropPiece", pieceKind: "rook", to: { x: 0, y: 2 } } as const;
  const actions = [
    movePiece("C3", "A3"),
    movePiece("C3", "A3", true),
    movePiece("D3", "A3"),
    movePiece("C3", "B3"),
    rook,
    { ...rook, pieceKind: "gold" as const },
    { ...rook, to: { x: 1, y: 2 } },
  ];
  for (const { actionKey } of [dailyPuzzleRules.shogi, dailyPuzzleRules["four-shogi"]]) {
    expect(new Set(actions.map(actionKey)).size).toBe(actions.length);
  }
});
