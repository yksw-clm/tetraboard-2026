import { Window } from "happy-dom";
import { test, expect, spyOn } from "bun:test";
import {
  shogiBoardPosition,
  shogiDisplayPosition,
  shogiAppearances,
} from "@tetraboard/shogi-ui/presentation";
import {
  coordinatesFor,
  pointerSquare,
  promotionPlacement,
} from "../src/lib/board/shogi/geometry.ts";
import { rotatedShogiViewer } from "../src/lib/board/rotation.ts";
import { examplePosition, availability, play } from "../src/routes/_web/dev/boards/positions.ts";

test("回転しても表示と実盤の座標を往復でき、上辺と右辺は基準の筋と段になる", () => {
  for (const [rotation, side, top, right] of [
    [0, "south", "987654321", "一二三四五六七八九"],
    [1, "east", "九八七六五四三二一", "987654321"],
    [2, "north", "123456789", "九八七六五四三二一"],
    [3, "west", "一二三四五六七八九", "123456789"],
  ] as const) {
    expect(rotatedShogiViewer("south", rotation)).toBe(side);
    const coordinates = coordinatesFor(side);
    expect(coordinates.map((c) => c.top).join("")).toBe(top);
    expect(coordinates.map((c) => c.right).join("")).toBe(right);
    const square = { x: 4, y: 2 };
    expect(shogiBoardPosition(shogiDisplayPosition(square, side), side)).toEqual(square);
  }
});

test("成りの選択をマスの中心に合わせ、四隅では盤の内側に収める", () => {
  const bounds = { left: 100, top: 50, width: 360, height: 360 };
  for (const scale of [
    shogiAppearances.classic.standardScale,
    shogiAppearances.classic.fourPlayerScale,
  ]) {
    const { left, top, pieceWidth } = promotionPlacement(
      bounds,
      { left: 208, top: 168, width: 39.5, height: 40.5 },
      scale,
    );
    expect(pieceWidth).toBeCloseTo(40 * scale);
    const width = 2 * (pieceWidth + 8) + 4;
    const height = (pieceWidth * 148) / 140 + 8;
    expect(left + width / 2).toBeCloseTo(208 + 39.5 / 2);
    expect(top + height / 2).toBeCloseTo(168 + 40.5 / 2);
    for (const x of [100, 420])
      for (const y of [50, 370]) {
        const placed = promotionPlacement(
          bounds,
          { left: x, top: y, width: 40, height: 40 },
          scale,
        );
        expect(placed.left).toBeCloseTo(x === 100 ? 100 : 460 - width);
        expect(placed.top).toBeCloseTo(y === 50 ? 50 : 410 - height);
      }
  }
});

test("両ゲームの見本で初手、成り、不成、持ち駒を打つ手をエンジンに反映できる", () => {
  for (const standard of [true, false]) {
    for (const scene of ["selected", "promotion", "hand"] as const) {
      const game = examplePosition(standard, scene);
      const actions = availability(game).legalActions.filter((action) =>
        scene === "hand"
          ? action.type === "dropPiece"
          : action.type === "movePiece" &&
            action.from.x === 4 &&
            action.from.y === (scene === "selected" ? 6 : 3) &&
            action.to.y === (scene === "selected" ? 5 : 2) &&
            action.to.x === 4,
      );
      expect(actions.length).toBeGreaterThan(0);
      if (scene === "promotion") expect(actions.length).toBe(2);
      for (const action of actions.slice(0, 2)) {
        const result = play(game, action);
        expect(result?.ok && result.state.moveNumber).toBe(game.moveNumber + 1);
      }
    }
  }
});

test("ポインター直下の子要素からマスを拾い、余白・別の盤・盤外を除く", () => {
  const window = new Window();
  const document = window.document;
  const grid = document.createElement("div");
  const square = document.createElement("button");
  square.dataset.square = "E3";
  const piece = document.createElement("span");
  square.append(piece);
  grid.append(square);
  const hit = spyOn(document, "elementFromPoint");
  const point = { clientX: 30, clientY: 50 };
  const target = () => pointerSquare(grid as unknown as HTMLElement, point);
  hit.mockReturnValue(piece);
  expect(target()).toEqual({ x: 4, y: 2 });
  expect(hit).toHaveBeenCalledWith(30, 50);
  hit.mockReturnValue(grid);
  expect(target()).toBeNull();
  square.remove();
  hit.mockReturnValue(piece);
  expect(target()).toBeNull();
  hit.mockReturnValue(null);
  expect(target()).toBeNull();
  window.close();
});
