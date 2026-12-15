import type { Side } from "@tetraboard/shogi-ui/types";
import { shogiSides } from "@tetraboard/shogi-ui/presentation";
export type QuarterTurn = 0 | 1 | 2 | 3;
export function rotatedShogiViewer(side: Side, rotation: QuarterTurn): Side {
  return shogiSides[(shogiSides.indexOf(side) + 4 - rotation) % 4]!;
}

export function boardPositionForDisplay(
  position: { x: number; y: number },
  size: number,
  rotation: QuarterTurn,
) {
  const { x, y } = position;
  const last = size - 1;
  switch (rotation) {
    case 0:
      return { x, y };
    case 1:
      return { x: y, y: last - x };
    case 2:
      return { x: last - x, y: last - y };
    case 3:
      return { x: last - y, y: x };
  }
}
