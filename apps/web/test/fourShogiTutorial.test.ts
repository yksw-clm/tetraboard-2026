import { describe, expect, test } from "bun:test";
import { fourShogiCatalog } from "@tetraboard/four-shogi/catalog";
import {
  applyAction,
  createInitialState,
  getCheckState,
  getLegalActions,
  getLegalActionsForSide,
  type FourShogiAction,
} from "@tetraboard/four-shogi/game";
import {
  createTutorialStepState,
  fourShogiTutorialSteps,
  nextTutorialStep,
  playTutorialCpuMove,
  playTutorialMove,
  restartTutorial,
  tutorialHint,
} from "../src/features/practice/fourShogiTutorial";

function completeStep(progress: ReturnType<typeof restartTutorial>) {
  while (!progress.stepComplete) {
    const exercise = fourShogiTutorialSteps[progress.stepIndex].exercises[progress.exerciseIndex];
    const result = playTutorialMove(progress, exercise.action);
    expect(result.ok).toBe(true);
    progress = result.progress;
    while (progress.pendingCpuMoves.length) progress = playTutorialCpuMove(progress);
  }
  return progress;
}

describe("四人将棋チュートリアル", () => {
  test("準備と全課題を合法手で再生し、入力を変更しない", () => {
    let progress = restartTutorial();
    for (const [index, step] of fourShogiTutorialSteps.entries()) {
      let state = createInitialState(fourShogiCatalog.defaultSettings);
      for (const { side, action } of step.preparation) {
        expect(state.turn).toBe(side);
        const result = applyAction(state, side, action);
        expect(result.ok).toBe(true);
        if (!result.ok) throw new Error(result.reason);
        state = result.state;
        expect(Object.values(getCheckState(state)).some(Boolean)).toBe(false);
        expect(state.eliminations).toEqual([]);
      }
      expect(createTutorialStepState(index)).toEqual(state);
      expect(progress.state).toEqual(state);
      while (!progress.stepComplete) {
        const exercise = step.exercises[progress.exerciseIndex];
        const snapshot = structuredClone(progress);
        const expected = applyAction(progress.state, "south", exercise.action);
        expect(expected.ok).toBe(true);
        const result = playTutorialMove(progress, exercise.action);
        expect(result.ok).toBe(true);
        expect(progress).toEqual(snapshot);
        progress = result.progress;
        for (const cpu of exercise.cpuMoves) {
          expect(progress.state.turn).toBe(cpu.side);
          expect(applyAction(progress.state, cpu.side, cpu.action).ok).toBe(true);
          const before = structuredClone(progress);
          const previous = progress;
          progress = playTutorialCpuMove(progress);
          expect(previous).toEqual(before);
        }
      }
      if (index < 2) progress = nextTutorialStep(progress);
    }
    expect(progress.complete).toBe(true);
    expect(nextTutorialStep(progress)).toEqual(progress);
    expect(restartTutorial()).toEqual(restartTutorial());
    expect(restartTutorial().stepIndex).toBe(0);
  });

  test("強調位置を意味ごとの組で示す", () => {
    const [pieces, kings] = fourShogiTutorialSteps[0].highlights;
    const board = createTutorialStepState(0).board;
    expect(pieces.label).toBe("あなた（南）の駒");
    expect(pieces.squares).toHaveLength(9);
    expect(pieces.squares.every(({ x, y }) => board[y][x]?.side === "south")).toBe(true);
    expect(kings.label).toBe("4人の王");
    expect(kings.squares).toHaveLength(4);
    expect(kings.squares.every(({ x, y }) => board[y][x]?.kind === "king")).toBe(true);
    expect(new Set(kings.squares.map(({ x, y }) => board[y][x]?.side)).size).toBe(4);
    for (const step of fourShogiTutorialSteps) {
      for (const group of step.highlights) {
        expect(group.label.length).toBeGreaterThan(0);
        expect(group.squares.length).toBeGreaterThan(0);
      }
    }
  });

  test("初期配置では南、西、北、東と回る", () => {
    let progress = restartTutorial();
    progress = playTutorialMove(progress, fourShogiTutorialSteps[0].exercises[0].action).progress;
    for (const turn of ["west", "north", "east"]) {
      expect(progress.state.turn).toBe(turn);
      progress = playTutorialCpuMove(progress);
    }
    expect(progress.state.turn).toBe("south");
    expect(progress.state.eliminations).toEqual([]);
  });

  test("王手された東が優先して応手する", () => {
    const progress = nextTutorialStep(completeStep(restartTutorial()));
    const result = playTutorialMove(progress, fourShogiTutorialSteps[1].exercises[0].action);
    expect(result.progress.state.turn).toBe("east");
    expect(result.progress.state.turn).not.toBe("west");
    expect(getCheckState(result.progress.state)).toEqual({
      south: false,
      west: false,
      north: false,
      east: true,
    });
    expect(result.progress.state.eliminations).toEqual([]);
    expect(getLegalActions(result.progress.state).length).toBeGreaterThan(0);
    expect(getCheckState(playTutorialCpuMove(result.progress).state).east).toBe(false);
  });

  test("東が詰んで裏王となり、残った歩を持ち駒にできる", () => {
    let progress = nextTutorialStep(
      completeStep(nextTutorialStep(completeStep(restartTutorial()))),
    );
    progress = playTutorialMove(progress, fourShogiTutorialSteps[2].exercises[0].action).progress;
    expect(progress.state.eliminations).toMatchObject([{ side: "east", reason: "checkmate" }]);
    expect(progress.state.board[4][8]).toMatchObject({ side: "east", kind: "king" });
    expect(progress.state.turn).toBe("west");
    progress = playTutorialCpuMove(progress);
    expect(progress.state.turn).toBe("north");
    progress = playTutorialCpuMove(progress);
    expect(progress.state.turn).toBe("south");
    expect(progress.state.board[4][4]).toMatchObject({ side: "east", kind: "pawn" });
    const before = progress.state.hands.south.pawn;
    progress = playTutorialMove(progress, fourShogiTutorialSteps[2].exercises[1].action).progress;
    expect(progress.state.hands.south.pawn).toBe(before + 1);
    expect(progress.state.lastMove?.captured).toMatchObject({ side: "east", kind: "pawn" });
    expect(progress.state.board[4][8]).toMatchObject({ side: "east", kind: "king" });
    expect(progress.state.eliminations).toMatchObject([{ side: "east", reason: "checkmate" }]);
    expect(getLegalActionsForSide(progress.state, "east")).toEqual([]);
    expect(
      applyAction(progress.state, "east", {
        type: "movePiece",
        from: { x: 8, y: 4 },
        to: { x: 8, y: 3 },
        promote: false,
      }),
    ).toEqual({ ok: false, reason: "already_eliminated" });
    expect(progress.complete).toBe(true);
  });

  test("指定外の合法手、不正手、成りの違いを拒みヒントを返す", () => {
    const progress = restartTutorial();
    const expected = fourShogiTutorialSteps[0].exercises[0].action;
    if (expected.type !== "movePiece") throw new Error("expected move");
    const other = getLegalActions(progress.state).find(
      (a) => JSON.stringify(a) !== JSON.stringify(expected),
    );
    if (!other) throw new Error("missing legal move");
    const invalid: FourShogiAction = { ...expected, to: { x: 0, y: 0 } };
    for (const action of [other, invalid, { ...expected, promote: true }]) {
      const before = structuredClone(progress);
      const result = playTutorialMove(progress, action);
      expect(result.ok).toBe(false);
      expect(result.progress).toBe(progress);
      if (!result.ok) expect(result.hint).toEqual(tutorialHint(progress));
      expect(progress).toEqual(before);
    }
  });
});
