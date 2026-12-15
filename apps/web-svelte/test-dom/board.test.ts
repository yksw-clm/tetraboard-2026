import { afterEach, expect, spyOn, test } from "bun:test";
import { tick, mount, unmount, flushSync as act, type ComponentProps } from "svelte";
import { createInitialState, getLegalActions } from "@tetraboard/four-shogi";
import Board from "../src/lib/board/shogi/FourShogiBoardLayout.svelte";
import type { FourShogiAction } from "@tetraboard/shogi-ui/types";
import { reactiveProps } from "./testProps.svelte.ts";
type Props = ComponentProps<typeof Board>;
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const remove of cleanup.splice(0)) remove();
});
function render(input: Props) {
  const container = document.createElement("div");
  document.body.append(container);
  const props = reactiveProps(input);
  const component = mount(Board, { target: container, props });
  act();
  const remove = () => {
    void unmount(component);
    container.remove();
  };
  cleanup.push(remove);
  return {
    container,
    rerender(next: Props) {
      act(() => Object.assign(props, next));
    },
  };
}
function props(onAction: (action: FourShogiAction) => void): Props {
  const initial = createInitialState({
    mode: "singles",
    players: { south: "s", west: "w", north: "n", east: "e" },
    threePlayerAttackProhibited: false,
  });
  const board = initial.board.map((row) =>
    row.map((piece) => (piece?.kind === "king" ? piece : null)),
  );
  board[3]![4] = { id: 100, side: "south", kind: "rook", promoted: false };
  const state = {
    ...initial,
    status: "playing" as const,
    result: null,
    turn: "south" as const,
    board,
    hands: { ...initial.hands, south: { ...initial.hands.south, gold: 1 } },
    nextPieceId: 101,
  };
  return {
    game: state,
    viewerSide: "west",
    interactionSide: "south",
    revision: "first",
    canPlay: true,
    legalActions: getLegalActions(state),
    playerCards: {},
    onAction,
  };
}
const plainMove: FourShogiAction = {
  type: "movePiece",
  from: { x: 4, y: 3 },
  to: { x: 4, y: 2 },
  promote: false,
};
const square = (view: HTMLElement, name: string) =>
  view.querySelector<HTMLButtonElement>(`[data-square="${name}"]`)!;

test("閲覧方向が異なっても操作陣営の持ち駒を打ち、成り選択も駒の向きにそろえる", () => {
  const sent: FourShogiAction[] = [];
  const input = props((action) => {
    sent.push(action);
  });
  const view = render(input);
  act(() => square(view.container, "E4").click());
  act(() => square(view.container, "E3").click());
  const menu = document.querySelector<HTMLElement>('[aria-label="成りの選択"]')!;
  expect(menu).not.toBeNull();
  for (const image of menu.querySelectorAll("img"))
    expect(image.getAttribute("data-piece-direction")).toBe("left");
  expect(sent).toHaveLength(0);
  act(() => menu.querySelector<HTMLButtonElement>('[aria-label="成らない"]')!.click());
  expect(sent).toEqual([plainMove]);
  view.rerender({ ...input, revision: "next" });
  const drop = input.legalActions.find((action) => action.type === "dropPiece")!;
  expect(drop.type).toBe("dropPiece");
  const gold = view.container.querySelector<HTMLButtonElement>(
    'button[aria-label^="南の持ち駒"][data-hand-kind="gold"]',
  )!;
  expect(gold.disabled).toBe(false);
  act(() => gold.click());
  act(() => square(view.container, `${"ABCDEFGHI"[drop.to.x]}${drop.to.y + 1}`).click());
  expect(sent).toEqual([plainMove, drop]);
});

test("局面を切り替えて元へ戻っても以前の成り選択を再表示しない", () => {
  const sent: FourShogiAction[] = [];
  const input = props((action) => {
    sent.push(action);
  });
  const view = render(input);
  act(() => square(view.container, "E4").click());
  act(() => square(view.container, "E3").click());
  expect(document.querySelector('[aria-label="成りの選択"]')).not.toBeNull();
  view.rerender({ ...input, revision: "other-position" });
  expect(document.querySelector('[aria-label="成りの選択"]') === null).toBe(true);
  view.rerender(input);
  expect(document.querySelector('[aria-label="成りの選択"]') === null).toBe(true);
  expect(sent).toEqual([]);
});

test("盤の上辺と右辺は回転後も基準の筋・段を示す", () => {
  const input = props(() => {});
  const view = render(input);
  for (const [viewerSide, top, right] of [
    ["south", "987654321", "一二三四五六七八九"],
    ["west", "一二三四五六七八九", "123456789"],
    ["north", "123456789", "九八七六五四三二一"],
    ["east", "九八七六五四三二一", "987654321"],
  ] as const) {
    view.rerender({ ...input, viewerSide });
    expect(view.container.querySelector('[data-testid="shogi-coordinates-top"]')?.textContent).toBe(
      top,
    );
    expect(
      view.container.querySelector('[data-testid="shogi-coordinates-right"]')?.textContent,
    ).toBe(right);
    expect(square(view.container, "E7").getAttribute("aria-label")).toContain("棋譜座標5七");
  }
});

test("ドラッグは回転後にポインター直下のマスへ着手し、盤の余白や盤外では送信しない", () => {
  const sent: FourShogiAction[] = [];
  const input = props((action) => {
    sent.push(action);
  });
  const view = render(input);
  const hitTest = spyOn(document, "elementFromPoint");
  const capture = spyOn(window.HTMLElement.prototype, "setPointerCapture").mockImplementation(
    () => {},
  );
  function dragTo(target: Element | null) {
    hitTest.mockReturnValue(target);
    const source = square(view.container, "E4");
    act(() => {
      for (const [type, clientX] of [
        ["pointerdown", 10],
        ["pointermove", 20],
        ["pointerup", 30],
      ] as const) {
        source.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            isPrimary: true,
            button: 0,
            clientX,
            clientY: 50,
            bubbles: true,
          }),
        );
      }
    });
  }
  try {
    dragTo(view.container.querySelector('[data-testid="shogi-board"]'));
    dragTo(view.container.querySelector('[data-testid="shogi-coordinates-top"] span'));
    dragTo(null);
    expect(sent).toEqual([]);

    for (const viewerSide of ["south", "west", "north", "east"] as const) {
      view.rerender({ ...input, viewerSide, revision: viewerSide });
      dragTo(square(view.container, "E5").firstElementChild);
      expect(hitTest).toHaveBeenLastCalledWith(30, 50);
    }
    expect(sent).toEqual(Array.from({ length: 4 }, () => ({ ...plainMove, to: { x: 4, y: 4 } })));
  } finally {
    capture.mockRestore();
    hitTest.mockRestore();
  }
});

test("成り選択は移動先ボタンの中心とゲームごとの駒幅に合わせ、盤端では内側に寄る", () => {
  const input = props(() => {});
  for (const standard of [false, true]) {
    const view = render({ ...input, viewerSide: "north", standard });
    const target = square(view.container, "E3");
    const board = spyOn(target.parentElement!, "getBoundingClientRect").mockReturnValue(
      new window.DOMRect(100, 50, 360, 360),
    );
    const bounds = spyOn(target, "getBoundingClientRect").mockReturnValue(
      new window.DOMRect(208, 168, 39.5, 40.5),
    );
    try {
      act(() => square(view.container, "E4").click());
      act(() => target.click());
      const menu = document.querySelector<HTMLElement>('[aria-label="成りの選択"]')!;
      const pieceWidth = 40 * (standard ? 0.86 : 0.82);
      const width = 2 * (pieceWidth + 8) + 4;
      const height = (pieceWidth * 148) / 140 + 8;
      expect(Number.parseFloat(menu.style.getPropertyValue("--shogi-piece-width"))).toBeCloseTo(
        pieceWidth,
      );
      expect(Number.parseFloat(menu.style.left) + width / 2).toBeCloseTo(208 + 39.5 / 2);
      expect(Number.parseFloat(menu.style.top) + height / 2).toBeCloseTo(168 + 40.5 / 2);

      bounds.mockReturnValue(new window.DOMRect(420, 370, 40, 40));
      act(() => window.dispatchEvent(new Event("resize")));
      expect(Number.parseFloat(menu.style.left) + width).toBeCloseTo(460);
      expect(Number.parseFloat(menu.style.top) + height).toBeCloseTo(410);
      cleanup.pop()!();
    } finally {
      bounds.mockRestore();
      board.mockRestore();
    }
  }
});

test("自由編集のマス選択から対局の着手を送信しない", () => {
  const sent: FourShogiAction[] = [];
  const selected: string[] = [];
  const input = props((action) => {
    sent.push(action);
  });
  const view = render({
    ...input,
    editing: {
      selected: null,
      onSelect: (position) => {
        selected.push(`${position.x}:${position.y}`);
      },
    },
  });
  act(() => {
    square(view.container, "E4").click();
    square(view.container, "A1").click();
  });
  expect(selected).toEqual(["4:3", "0:0"]);
  expect(sent).toEqual([]);
  expect(document.querySelector('[aria-label="成りの選択"]')).toBeNull();
});

test("再接続後に同じ局面の合法手を確認してから成りを復元する", () => {
  const promotionContext = {
    instanceId: "room",
    playerId: "me",
    roundId: "round",
    positionRevision: 1,
    side: "south" as const,
    confirmed: true,
  };
  const input = { ...props(() => {}), promotionContext };
  const first = render(input);
  act(() => square(first.container, "E4").click());
  act(() => square(first.container, "E3").click());
  const key = "tetraboard:shogi-promotion:room:me";
  expect(sessionStorage.getItem(key)).not.toBeNull();
  cleanup.pop()!();
  const view = render({
    ...input,
    legalActions: [],
    promotionContext: { ...promotionContext, confirmed: false },
  });
  expect(document.querySelector('[aria-label="成りの選択"]')).toBeNull();
  view.rerender(input);
  expect(document.querySelector('[aria-label="成りの選択"]')).not.toBeNull();
  view.rerender({ ...input, promotionContext: { ...promotionContext, positionRevision: 2 } });
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(document.querySelector('[aria-label="成りの選択"]')).toBeNull();
});

test("6ゲームの見本を並べて、成りの選択と着石を独立して操作できる", async () => {
  let cancelled = 0;
  const animation = spyOn(window.HTMLElement.prototype, "animate").mockImplementation(
    () =>
      ({
        cancel() {
          cancelled++;
        },
      }) as Animation,
  );
  cleanup.push(() => animation.mockRestore());
  const { default: Examples } = await import("../src/routes/_web/dev/boards/Examples.svelte");
  const target = document.createElement("div");
  document.body.append(target);
  const component = mount(Examples, { target });
  cleanup.push(() => {
    void unmount(component);
    target.remove();
  });
  act();
  for (let n = 0; n < 4; n++) await tick();
  act();
  expect(target.querySelectorAll('[data-testid="shogi-board"]')).toHaveLength(20);
  const sections = target.querySelectorAll('section:has([data-testid="shogi-board"])');
  expect(sections).toHaveLength(2);
  for (const section of sections) {
    expect(section.querySelector('[data-square="E7"][data-selected]')).not.toBeNull();
    const choice = section.querySelector<HTMLButtonElement>('button[aria-label="成る"]')!;
    expect(choice).not.toBeNull();
    act(() => choice.click());
    expect(
      section.querySelector('[data-square="E3"][data-last-move="to"]')?.getAttribute("aria-label"),
    ).toContain("と金");
  }
  expect(animation).toHaveBeenCalledTimes(2);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(cancelled).toBe(2);
  for (const [name, count] of [
    ["リバーシ", 6],
    ["四人リバーシ", 8],
    ["五目並べ", 6],
    ["四人五目並べ", 8],
  ] as const) {
    const boards = target.querySelectorAll(`[aria-label="${name}の盤面"]`);
    expect(boards).toHaveLength(count);
    const board = boards[0]!;
    const stones = () => board.querySelectorAll("[data-board-piece]").length;
    const initial = stones();
    const point = board.querySelector<HTMLButtonElement>("button:not([disabled])")!;
    act(() => point.click());
    expect(stones()).toBe(initial + 1);
    act(() => board.parentElement!.querySelector("button")!.click());
    expect(stones()).toBe(initial);
  }
});

test("王手、脱落した持ち駒、未確定の手、陣形を表示し、三人攻撃の手を送信しない", () => {
  const sent: FourShogiAction[] = [];
  const input = props((action) => {
    sent.push(action);
  });
  let dismissed = false;
  const { container } = render({
    ...input,
    compact: true,
    game: { ...input.game, eliminations: [{ side: "north" }] },
    eliminatedHands: { north: { silver: 2, gold: 0, pawn: 0, rook: 0 } },
    legalActions: [],
    threePlayerAttackForbiddenActions: [plainMove],
    checkState: { south: true, north: true },
    highlights: [
      { square: plainMove.to, tone: 0 },
      { square: plainMove.to, tone: "hint" },
    ],
    pendingAction: plainMove,
    formationNotice: "陣形",
    onFormationNoticeDismiss: () => {
      dismissed = true;
    },
  });
  expect(square(container, "E9").dataset.check).toBe("true");
  expect(square(container, "E1").dataset.check).toBeUndefined();
  const silver = container.querySelector<HTMLButtonElement>(
    '[data-side="north"] [data-hand-kind="silver"]',
  )!;
  expect(silver.disabled).toBe(true);
  expect(silver.getAttribute("aria-label")).toContain("銀2枚");
  expect(container.querySelector('[role="status"]')?.textContent).toBe("陣形");
  act(() => square(container, "E4").click());
  expect(dismissed).toBe(true);
  expect(container.querySelector('[role="status"]')).toBeNull();
  const destination = square(container, "E3");
  expect(destination.querySelector('[data-tutorial-highlight="hint"]')).not.toBeNull();
  expect(destination.dataset.pendingMove).toBe("true");
  expect(destination.dataset.threePlayerAttackForbidden).toBe("true");
  expect(destination.disabled).toBe(true);
  act(() => destination.click());
  expect(sent).toEqual([]);
});

test("成りを Escape で取り消すと移動元にフォーカスが戻る", () => {
  const { container } = render(props(() => {}));
  const from = square(container, "E4");
  act(() => from.click());
  act(() => square(container, "E3").click());
  expect(document.activeElement?.getAttribute("aria-label")).toBe("成る");
  act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(document.activeElement).toBe(from);
  expect(document.querySelector('[aria-label="成りの選択"]')).toBeNull();
});
