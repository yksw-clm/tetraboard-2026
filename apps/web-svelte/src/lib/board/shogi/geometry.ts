import type { Side, Position } from "@tetraboard/shogi-ui/types";
import { shogiSides, shogiBoardPosition } from "@tetraboard/shogi-ui/presentation";
import { shogiNotationFile, shogiNotationRank } from "@tetraboard/shogi-ui/notation";

export type QuarterTurn = 0 | 1 | 2 | 3;
export function rotatedShogiViewer(side: Side, rotation: QuarterTurn): Side {
  return shogiSides[(shogiSides.indexOf(side) + 4 - rotation) % 4]!;
}

export function coordinatesFor(viewer: Side) {
  const sideways = viewer === "west" || viewer === "east";
  return Array.from({ length: 9 }, (_, index) => {
    const top = shogiBoardPosition({ x: index, y: 0 }, viewer);
    const right = shogiBoardPosition({ x: 8, y: index }, viewer);
    return {
      top: sideways ? shogiNotationRank(top.y) : shogiNotationFile(top.x),
      right: sideways ? shogiNotationFile(right.x) : shogiNotationRank(right.y),
    };
  });
}

export function pointerSquare(
  grid: HTMLElement,
  point: Pick<PointerEvent, "clientX" | "clientY">,
): Position | null {
  const target = grid.ownerDocument
    .elementFromPoint(point.clientX, point.clientY)
    ?.closest<HTMLButtonElement>("button[data-square]");
  const name = target?.dataset.square;
  if (!target || !name || !grid.contains(target)) return null;
  return { x: name.charCodeAt(0) - "A".charCodeAt(0), y: Number(name[1]) - 1 };
}

type Bounds = Pick<DOMRect, "left" | "top" | "width" | "height">;
export function promotionPlacement(bounds: Bounds, square: Bounds, pieceScale: number) {
  const pieceWidth = (bounds.width / 9) * pieceScale;
  const width = 2 * (pieceWidth + 8) + 4;
  const height = (pieceWidth * 148) / 140 + 8;
  return {
    pieceWidth,
    left:
      bounds.left +
      Math.max(
        0,
        Math.min(bounds.width - width, square.left - bounds.left + (square.width - width) / 2),
      ),
    top:
      bounds.top +
      Math.max(
        0,
        Math.min(bounds.height - height, square.top - bounds.top + (square.height - height) / 2),
      ),
  };
}
