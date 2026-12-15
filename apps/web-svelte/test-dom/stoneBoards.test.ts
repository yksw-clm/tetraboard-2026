import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { mount, unmount, flushSync as act, type Component } from "svelte";
import * as reversi from "@tetraboard/reversi";
import * as fourReversi from "@tetraboard/four-reversi";
import * as gomoku from "@tetraboard/gomoku";
import * as fourGomoku from "@tetraboard/four-gomoku";
import FourReversiBoard from "../src/lib/board/reversi/FourReversiBoard.svelte";
import GomokuBoard from "../src/lib/board/gomoku/GomokuBoard.svelte";
import { browserSettings, browserSettingsKey } from "../src/lib/client/browserSettings.ts";
import { reactiveProps } from "./testProps.svelte.ts";
const cleanup = new Set<() => void>();
function render<P extends Record<string, unknown>>(Board: Component<P>, input: NoInfer<P>) {
  const target = document.createElement("div");
  document.body.append(target);
  const props = reactiveProps(input);
  const component = mount(Board, { target, props });
  act();
  function remove() {
    cleanup.delete(remove);
    void unmount(component);
    target.remove();
  }
  cleanup.add(remove);
  return {
    target,
    remove,
    update(next: Partial<P>) {
      act(() => Object.assign(props, next));
    },
  };
}
type Played = {
  element: Element;
  frames: Keyframe[];
  duration: number;
  cancel: ReturnType<typeof mock>;
};
let played: Played[];
let restoreAnimate: () => void;
let media: MediaQueryList;
let mediaMock: ReturnType<typeof spyOn>;
const motion = (moveNumber: number, scope = "round-1") => ({ scope, moveNumber });
beforeEach(() => {
  played = [];
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "animate");
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value(this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
      const cancel = mock(() => {});
      played.push({ element: this, frames, duration: Number(options.duration), cancel });
      return { cancel, onfinish: null, oncancel: null };
    },
  });
  restoreAnimate = () => {
    if (descriptor) Object.defineProperty(Element.prototype, "animate", descriptor);
    else Reflect.deleteProperty(Element.prototype, "animate");
  };
  media = window.matchMedia("(prefers-reduced-motion: reduce)");
  Object.defineProperty(media, "matches", { configurable: true, value: false });
  mediaMock = spyOn(window, "matchMedia").mockReturnValue(media);
});
afterEach(() => {
  for (const remove of cleanup) remove();
  act(() => browserSettings.update({ boardAnimationsEnabled: true }));
  restoreAnimate();
  mediaMock.mockRestore();
});

test("設定OFFで反転中も即時停止し、OFF中の着手を再演せずON後の新しい手から再開する", () => {
  const initial = reversi.createInitialState();
  const next = changed(
    reversi.applyAction(initial, {
      type: "placeStone",
      position: reversi.getLegalMoves(initial)[0]!,
    }),
  );
  const second = changed(
    reversi.applyAction(next, { type: "placeStone", position: reversi.getLegalMoves(next)[0]! }),
  );
  const third = changed(
    reversi.applyAction(second, {
      type: "placeStone",
      position: reversi.getLegalMoves(second)[0]!,
    }),
  );
  const board = (game: reversi.ReversiState) => ({
    game,
    motion: motion(game.moveNumber),
    legalMoves: [],
    canPlay: false,
    onPlaceStone: () => {},
  });
  const view = render(FourReversiBoard, board(initial));
  view.update(board(next));
  expect(played.some((p) => p.duration === 220)).toBe(true);
  const firstCount = played.length;
  act(() => browserSettings.update({ boardAnimationsEnabled: false }));
  expect(played.every((p) => p.cancel.mock.calls.length === 1)).toBe(true);
  view.update(board(second));
  expect(played).toHaveLength(firstCount);
  act(() => browserSettings.update({ boardAnimationsEnabled: true }));
  expect(played).toHaveLength(firstCount);
  view.update(board(third));
  expect(played.length).toBeGreaterThan(firstCount);
});

test("保存済みOFFと別タブの変更を着地へ反映し、ONでもOSの動き低減設定を優先する", () => {
  act(() => browserSettings.update({ boardAnimationsEnabled: false }));
  const initial = gomoku.createInitialState();
  const next = changed(
    gomoku.applyAction(initial, { type: "placeStone", position: { x: 7, y: 7 } }),
  );
  const second = changed(
    gomoku.applyAction(next, { type: "placeStone", position: { x: 8, y: 7 } }),
  );
  const third = changed(
    gomoku.applyAction(second, { type: "placeStone", position: { x: 7, y: 8 } }),
  );
  const board = (game: gomoku.GomokuState) => ({
    game,
    motion: motion(game.moveNumber),
    canPlay: false,
    onPlaceStone: () => {},
  });
  const view = render(GomokuBoard, board(initial));
  view.update(board(next));
  expect(played).toHaveLength(0);
  const sync = (boardAnimationsEnabled: boolean) => {
    const value = JSON.stringify({ boardAnimationsEnabled });
    window.localStorage.setItem(browserSettingsKey, value);
    act(() =>
      window.dispatchEvent(
        new window.StorageEvent("storage", { key: browserSettingsKey, newValue: value }),
      ),
    );
  };
  sync(true);
  expect(played).toHaveLength(0);
  view.update(board(second));
  expect(played).toHaveLength(1);
  sync(false);
  expect(played[0]!.cancel).toHaveBeenCalledTimes(1);
  act(() => {
    Object.defineProperty(media, "matches", { configurable: true, value: true });
    media.dispatchEvent(new Event("change"));
  });
  sync(true);
  view.update(board(third));
  expect(played).toHaveLength(1);
});

function changed<T>(result: { ok: true; state: T } | { ok: false }): T {
  if (!result.ok) throw new Error("Invalid animation fixture move");
  return result.state;
}
const square = (play: Played) => play.element.getAttribute("data-board-piece");

for (const [name, fixture] of [
  [
    "リバーシ",
    () => {
      const initial = reversi.createInitialState();
      const position = reversi.getLegalMoves(initial)[0]!;
      return {
        initial,
        position,
        next: changed(reversi.applyAction(initial, { type: "placeStone", position })),
      };
    },
  ],
  [
    "四人リバーシ",
    () => {
      const initial = fourReversi.createInitialState("singles");
      const position = fourReversi.getLegalMoves(initial)[0]!;
      return {
        initial,
        position,
        next: changed(fourReversi.applyAction(initial, { type: "placeStone", position })),
      };
    },
  ],
] as const) {
  test(`${name}は初期配置を動かさず、置いた石を150ms、取った石を220msで演出する`, () => {
    const { initial, position, next } = fixture();
    const board = (game: typeof initial) => ({
      game,
      motion: motion(game.moveNumber),
      legalMoves: [],
      canPlay: false,
      onPlaceStone: () => {},
    });
    const view = render(FourReversiBoard, board(initial));
    expect(played).toHaveLength(0);
    view.update(board(next));
    expect(played.filter((p) => p.duration === 150).map(square)).toEqual([
      `${position.x},${position.y}`,
    ]);
    const flipped = played.filter((p) => p.duration === 220);
    expect(flipped.length).toBeGreaterThan(0);
    for (const p of flipped) {
      const [x, y] = square(p)!.split(",").map(Number);
      expect(p.frames[0]!.backgroundImage).toBe(`var(--stone-${initial.board[y!]![x!]})`);
      expect(p.frames.at(-1)!.backgroundImage).toBe(`var(--stone-${next.board[y!]![x!]})`);
    }
    const count = played.length;
    view.update(board(structuredClone(next)));
    expect(played).toHaveLength(count);
    expect(played.every((p) => p.cancel.mock.calls.length === 0)).toBe(true);
    view.remove();
    expect(played.every((p) => p.cancel.mock.calls.length === 1)).toBe(true);
  });
}

test("四人リバーシの白・赤・青を元の色から同時に220msで反転する", () => {
  const board: fourReversi.Cell[][] = Array.from({ length: 8 }, () => Array(8).fill(null));
  board[0] = ["black", "white", "red", "blue", null, null, null, null];
  board[7] = ["white", "red", "blue", null, null, null, null, null];
  const initial = { ...fourReversi.createInitialState("singles"), board };
  const next = changed(
    fourReversi.applyAction(initial, { type: "placeStone", position: { x: 4, y: 0 } }),
  );
  const component = (game: fourReversi.FourReversiState) => ({
    game,
    motion: motion(game.moveNumber),
    legalMoves: [],
    canPlay: false,
    onPlaceStone: () => {},
  });
  const view = render(FourReversiBoard, component(initial));
  view.update(component(next));
  expect(played.map((p) => p.duration).sort()).toEqual([150, 220, 220, 220]);
  expect(played.filter((p) => p.duration === 220).map((p) => p.frames[0]!.backgroundImage)).toEqual(
    ["var(--stone-white)", "var(--stone-red)", "var(--stone-blue)"],
  );
  expect(view.target.querySelector('[aria-label^="B1：黒"]')).not.toBeNull();
});

for (const four of [false, true]) {
  test(`${four ? "四人五目並べ" : "五目並べ"}は着石を150msで表示し、演出完了前でも次の操作を受け付ける`, () => {
    const initial = four ? fourGomoku.createInitialState() : gomoku.createInitialState();
    const action = { type: "placeStone" as const, position: { x: 7, y: 7 } };
    const next = four
      ? changed(fourGomoku.applyAction(initial as fourGomoku.FourGomokuState, action))
      : changed(gomoku.applyAction(initial as gomoku.GomokuState, action));
    const onPlace = mock(() => {});
    const board = (game: typeof initial) => ({
      game,
      motion: motion(game.moveNumber),
      canPlay: true,
      onPlaceStone: onPlace,
    });
    const view = render(GomokuBoard, board(initial));
    expect(played).toHaveLength(0);
    view.update(board(next));
    expect(played.map((p) => [square(p), p.duration])).toEqual([["7,7", 150]]);
    const button = view.target.querySelector<HTMLButtonElement>('[aria-label="I8 空点"]')!;
    expect(button.disabled).toBe(false);
    act(() => button.click());
    expect(onPlace).toHaveBeenCalledWith({ x: 8, y: 7 });
    expect(played[0]!.cancel).not.toHaveBeenCalled();
  });
}

test("複数手の反映・回転・再戦・棋譜・再接続では再演せず、その後の新しい手を演出する", () => {
  const initial = gomoku.createInitialState();
  const next = changed(
    gomoku.applyAction(initial, { type: "placeStone", position: { x: 7, y: 7 } }),
  );
  const second = changed(
    gomoku.applyAction(next, { type: "placeStone", position: { x: 8, y: 7 } }),
  );
  const board = (
    game: gomoku.GomokuState,
    context = motion(game.moveNumber) as ReturnType<typeof motion> | null,
    rotation: 0 | 2 = 0,
  ) => ({ game, motion: context, rotation, canPlay: false, onPlaceStone: () => {} });
  const view = render(GomokuBoard, board(initial));
  view.update(board(second));
  view.update(board(second, motion(2), 2));
  view.update(board(initial, motion(0, "round-2")));
  view.update(board(next, null));
  view.update(board(initial, null));
  view.update(board(next, motion(1)));
  expect(played).toHaveLength(0);
  view.update(board(second));
  expect(played.map(square)).toEqual(["8,7"]);
});

test("動きを減らす設定の途中変更で停止し、抑制中の着手は後から再演しない", () => {
  const initial = gomoku.createInitialState();
  const next = changed(
    gomoku.applyAction(initial, { type: "placeStone", position: { x: 7, y: 7 } }),
  );
  const board = (game: gomoku.GomokuState) => ({
    game,
    motion: motion(game.moveNumber),
    canPlay: false,
    onPlaceStone: () => {},
  });
  const view = render(GomokuBoard, board(initial));
  view.update(board(next));
  expect(played).toHaveLength(1);
  act(() => {
    Object.defineProperty(media, "matches", { configurable: true, value: true });
    media.dispatchEvent(new Event("change"));
  });
  expect(played[0]!.cancel).toHaveBeenCalledTimes(1);
  view.update(board(initial));
  view.update(board(next));
  expect(played).toHaveLength(1);
  act(() => {
    Object.defineProperty(media, "matches", { configurable: true, value: false });
    media.dispatchEvent(new Event("change"));
  });
  view.update(board(next));
  expect(played).toHaveLength(1);
});

test("初回表示を動かさず、非表示への切替で再生を停止する", () => {
  const initial = gomoku.createInitialState();
  const next = changed(
    gomoku.applyAction(initial, { type: "placeStone", position: { x: 7, y: 7 } }),
  );
  const board = (game: gomoku.GomokuState) => ({
    game,
    motion: motion(game.moveNumber),
    canPlay: false,
    onPlaceStone: () => {},
  });
  const view = render(GomokuBoard, board(initial));
  expect(played).toHaveLength(0);
  view.update(board(next));
  expect(played).toHaveLength(1);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(played[0]!.cancel).toHaveBeenCalledTimes(1);
  view.update(board(next));
  expect(played).toHaveLength(1);
});

test("リバーシは回転や外観変更後も元の合法手だけを通知し、直前の手を示す", () => {
  const game = reversi.createInitialState();
  const legalMoves = reversi.getLegalMoves(game);
  const onPlaceStone = mock((_position: reversi.Position) => {});
  const { target, update } = render(FourReversiBoard, {
    game,
    legalMoves,
    canPlay: true,
    onPlaceStone,
    label: "リバーシの盤面",
  });
  const group = target.querySelector('[aria-label="リバーシの盤面"]')!;
  expect(group.getAttribute("data-reversi-appearance")).toBe("classic");
  expect(group.querySelectorAll("button")).toHaveLength(64);
  expect(group.querySelectorAll(".stone-black")).toHaveLength(2);
  expect(group.querySelectorAll(".stone-white")).toHaveLength(2);
  for (const [rotation, appearance, first] of [
    [0, "classic", "A1"],
    [1, "walnut", "A8"],
    [2, "slate", "H8"],
    [3, "classic", "H1"],
  ] as const) {
    update({ rotation, appearance });
    expect(group.getAttribute("data-reversi-appearance")).toBe(appearance);
    expect(group.querySelector("button")!.getAttribute("aria-label")).toStartWith(first);
    expect(group.querySelectorAll(".reversi-legal-move")).toHaveLength(legalMoves.length);
    expect(group.querySelectorAll("button:not([disabled])")).toHaveLength(legalMoves.length);
    group.querySelector<HTMLButtonElement>('[aria-label="A1：空き"]')!.click();
    group.querySelector<HTMLButtonElement>('[aria-label="D3：空き、置けます"]')!.click();
    expect(onPlaceStone.mock.calls).toEqual([[{ x: 3, y: 2 }]]);
    onPlaceStone.mockClear();
  }
  const next = changed(reversi.applyAction(game, { type: "placeStone", position: { x: 3, y: 2 } }));
  update({ game: next, canPlay: false, legalMoves: reversi.getLegalMoves(next) });
  expect(group.querySelectorAll("button:not([disabled]),.reversi-legal-move")).toHaveLength(0);
  expect(group.querySelector('[aria-label="D3：黒、直前の手"] .stone-black')).not.toBeNull();
});
function gomokuFrames(four: boolean) {
  const players = four ? 4 : 2;
  let game = four ? fourGomoku.createInitialState() : gomoku.createInitialState();
  const frames = [game];
  for (let i = 0; i <= players * 4; i++) {
    const action = {
      type: "placeStone" as const,
      position: { x: Math.floor(i / players), y: (i % players) * 2 },
    };
    game =
      "mode" in game
        ? changed(fourGomoku.applyAction(game, action))
        : changed(gomoku.applyAction(game, action));
    frames.push(game);
  }
  return frames;
}

function stoneStyle(stone: Element) {
  const fill = stone.getAttribute("fill")!;
  const gradientId = /^url\(#(.+)\)$/.exec(fill)?.[1];
  const gradient = [...stone.closest("svg")!.querySelectorAll("defs [id]")].find(
    (gradient) => gradient.id === gradientId,
  );
  return {
    fill: gradient
      ? [...gradient.querySelectorAll("stop")].map((stop) => stop.getAttribute("stop-color"))
      : fill,
    highlightPosition: gradient ? [gradient.getAttribute("cx"), gradient.getAttribute("cy")] : null,
    edge: stone.getAttribute("stroke"),
    width: stone.getAttribute("stroke-width"),
    radius: stone.getAttribute("r"),
  };
}

const looks = [
  {
    id: "classic",
    face: "#e7c48c",
    line: "#72502e",
    coordinates: "#4a321d",
    winning: "#7c3aed",
    fills: [
      ["#555", "#171717"],
      ["#fff", "#e5e5e5"],
      ["#ff7777", "#b91c1c"],
      ["#72b3ff", "#1d4ed8"],
    ],
    edges: ["#171717", "#a89880", "#171717", "#171717"],
    edgeWidth: "0.025",
  },
  {
    id: "celadon",
    face: "#c7ded1",
    line: "#466354",
    coordinates: "#253d35",
    winning: "#5922a3",
    fills: ["#263238", "#fffaf1", "#a12e30", "#244e88"],
    edges: ["#182925", "#4a5f54", "#651d22", "#163859"],
    edgeWidth: "0.025",
  },
  {
    id: "indigo",
    face: "#20364c",
    line: "#8ba6b4",
    coordinates: "#d4e0e4",
    winning: "#ffdb77",
    fills: [
      ["#445262", "#131b26"],
      ["#ffffff", "#e2eaf0"],
      ["#ca5656", "#891f2e"],
      ["#457cba", "#214677"],
    ],
    edges: ["#c2d1d8", "#f7fafb", "#ffc1b9", "#bcdeff"],
    edgeWidth: "0.05",
  },
];

test.each(looks)("$id の二人・四人の盤、座標、石、五連、最終手と操作を描画する", (look) => {
  const onPlaceStone = mock((_position: gomoku.Position) => {});
  const props = { appearance: look.id, canPlay: false, onPlaceStone };
  const frames = gomokuFrames(true);
  const two = render(GomokuBoard, { ...props, game: gomokuFrames(false).at(-1)! }).target;
  const four = render(GomokuBoard, {
    ...props,
    game: frames[16]!,
    rotation: 1,
    canPlay: true,
  }).target;
  const completedFour = render(GomokuBoard, { ...props, game: frames[17]! }).target;
  for (const drawing of [two.querySelector("svg")!, four.querySelector("svg")!]) {
    expect(drawing.getAttribute("aria-hidden")).toBe("true");
    expect(drawing.querySelector("rect")!.getAttribute("fill")).toBe(look.face);
    expect(
      drawing.querySelectorAll(`path[stroke="${look.line}"][stroke-width="0.025"]`),
    ).toHaveLength(15);
    expect(drawing.querySelectorAll(`circle[r="0.08"][fill="${look.line}"]`)).toHaveLength(5);
  }
  expect(two.querySelectorAll(`text[fill="${look.coordinates}"]`)).toHaveLength(30);
  expect([...two.querySelectorAll("text")].slice(0, 4).map((text) => text.textContent)).toEqual([
    "A",
    "1",
    "B",
    "2",
  ]);
  expect(four.querySelectorAll(`text[fill="${look.coordinates}"]`)).toHaveLength(30);
  expect([...four.querySelectorAll("text")].slice(0, 4).map((text) => text.textContent)).toEqual([
    "15",
    "A",
    "14",
    "B",
  ]);
  expect(four.querySelector("img")).toBeNull();

  for (const [index, row] of [0, 2, 4, 6].entries()) {
    const stone = four.querySelector(`[data-board-piece="0,${row}"] > circle`)!;
    expect(stoneStyle(stone)).toEqual({
      fill: look.fills[index]!,
      highlightPosition: look.id === "celadon" ? null : ["30%", "25%"],
      edge: look.edges[index]!,
      width: look.edgeWidth,
      radius: "0.43",
    });
  }
  const twoStones = [...two.querySelectorAll("[data-board-piece] > circle")].map(stoneStyle);
  expect(
    twoStones.filter((stone) => stone.edge === look.winning && stone.width === "0.095"),
  ).toHaveLength(5);
  expect(
    twoStones.filter((stone) => stone.edge === look.winning).map((stone) => stone.fill),
  ).toEqual(Array.from({ length: 5 }, () => look.fills[0]!));
  expect(
    twoStones.filter((stone) => stone.edge === look.edges[1]).map((stone) => stone.fill),
  ).toEqual(Array.from({ length: 4 }, () => look.fills[1]!));
  expect(
    completedFour.querySelectorAll(
      `[data-board-piece] > circle[stroke="${look.winning}"][stroke-width="0.095"]`,
    ),
  ).toHaveLength(5);
  expect(four.querySelectorAll(`[stroke="${look.winning}"]`)).toHaveLength(0);
  expect(two.querySelectorAll('[data-latest="true"] circle')).toHaveLength(2);
  expect(two.querySelectorAll("[data-last-move]")).toHaveLength(1);
  for (const [index, position] of ["D1", "D3", "D5", "D7"].entries()) {
    const mark = four.querySelector(`[data-last-move="${position}"]`)!;
    const latest = index === 3;
    const ink = index === 1 ? "#171717" : "#ffffff";
    expect(mark.getAttribute("data-latest")).toBe(String(latest));
    expect(mark.querySelectorAll("circle")).toHaveLength(latest ? 2 : 1);
    expect(mark.querySelector("circle")!.getAttribute("stroke")).toBe(ink);
    expect(mark.querySelector("circle")!.getAttribute("stroke-width")).toBe(
      latest ? "0.075" : "0.05",
    );
    if (latest) expect(mark.querySelector('circle[r="0.08"]')!.getAttribute("fill")).toBe(ink);
  }

  const buttons = [...four.querySelectorAll("button")];
  expect(new Set(buttons.map((button) => button.getAttribute("aria-label"))).size).toBe(225);
  expect(buttons[0]!.getAttribute("aria-label")).toBe("A15 空点");
  for (const label of ["A1 黒", "A3 白", "A5 赤", "A7 青"])
    expect(four.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.disabled).toBe(true);
  for (const board of [two, completedFour]) {
    expect(board.querySelectorAll("button")).toHaveLength(225);
    expect(board.querySelectorAll("button:not([disabled])")).toHaveLength(0);
  }
  act(() => buttons[0]!.click());
  expect(onPlaceStone.mock.calls).toEqual([[{ x: 0, y: 14 }]]);
});

test("五目並べは禁手の判定を呼び出し側に任せ、手番外は空点を押せない", () => {
  const initial = gomoku.createInitialState();
  const game = { ...initial, board: initial.board.map((row) => [...row]) };
  for (const [x, y] of [
    [6, 7],
    [8, 7],
    [7, 6],
    [7, 8],
  ] as const)
    game.board[y]![x] = "black";
  const onPlaceStone = mock((_position: gomoku.Position) => {});
  const { target, update } = render(GomokuBoard, {
    game,
    canPlay: true,
    legalMoves: [],
    onPlaceStone,
    fitBoardSize: true,
  });
  expect(
    target
      .querySelector('[aria-label="五目並べの盤面"]')!
      .classList.contains("w-[var(--board-size)]"),
  ).toBe(true);
  const point = target.querySelector<HTMLButtonElement>('[aria-label="H8 空点"]')!;
  point.click();
  update({ canPlay: false });
  point.click();
  expect(onPlaceStone.mock.calls).toEqual([[{ x: 7, y: 7 }]]);
});

for (const four of [false, true]) {
  test(`${four ? "四人" : ""}五目並べの回転と巻き戻しで最終手と五連が追従する`, () => {
    const frames = gomokuFrames(four);
    const { target, update } = render(GomokuBoard, {
      game: frames.at(-1)!,
      canPlay: false,
      onPlaceStone: () => {},
    });
    expect(target.querySelectorAll('[stroke="#7c3aed"]')).toHaveLength(5);
    const marks = () =>
      Array.from(target.querySelectorAll("[data-last-move]"), (el) =>
        el.getAttribute("data-last-move"),
      ).sort();
    update({ game: frames[4]!, rotation: four ? 1 : 2 });
    expect(target.querySelectorAll('[stroke="#7c3aed"]')).toHaveLength(0);
    expect(marks()).toEqual(four ? ["A1", "A3", "A5", "A7"] : ["B3"]);
    expect(target.querySelector("button")!.getAttribute("aria-label")).toBe(
      four ? "A15 空点" : "O15 空点",
    );
    const stone = target.querySelector('[data-board-piece="0,0"] > circle')!;
    expect(stone.getAttribute("cx")).toBe("15.1");
    expect(stone.getAttribute("cy")).toBe(four ? "1.1" : "15.1");
    update({ game: frames[5]!, rotation: 0 });
    expect(marks()).toEqual(four ? ["A3", "A5", "A7", "B1"] : ["C1"]);
    update({ game: frames[0]! });
    expect(marks()).toEqual([]);
  });
}
