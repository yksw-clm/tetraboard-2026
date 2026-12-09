import { boardSize, directions, inBounds, type Position } from "@tetraboard/gomoku";

export const points = Array.from({ length: boardSize * boardSize }, (_, index) => ({
  x: index % boardSize,
  y: Math.floor(index / boardSize),
}));

const fiveWindows = points.flatMap(({ x, y }) =>
  directions.flatMap(([dx, dy]) =>
    inBounds({ x: x + 4 * dx, y: y + 4 * dy })
      ? [Array.from({ length: 5 }, (_, i) => points[(y + i * dy) * boardSize + x + i * dx])]
      : [],
  ),
);

export function pointIndex({ x, y }: Position): number {
  return y * boardSize + x;
}

export function comparePoints(a: Position, b: Position): number {
  return pointIndex(a) - pointIndex(b);
}

export function placeStone(position: Position) {
  return { type: "placeStone" as const, position: { ...position } };
}

export function placeOnBoard<Color>(
  board: readonly (readonly (Color | null)[])[],
  { x, y }: Position,
  color: Color,
) {
  const next = [...board];
  const row = [...next[y]];
  row[x] = color;
  next[y] = row;
  return next;
}

export function scanFiveWindows<Color, Side>(
  board: readonly (readonly (Color | null)[])[],
  sideOf: (color: Color) => Side,
  visit: (side: Side, empty: Position[]) => void,
): void {
  for (const window of fiveWindows) {
    let side: Side | undefined;
    const empty: Position[] = [];
    for (const point of window) {
      const cell = board[point.y][point.x];
      if (cell === null) {
        empty.push(point);
        if (empty.length > 2) break;
      } else {
        const cellSide = sideOf(cell);
        if (side !== undefined && cellSide !== side) {
          side = undefined;
          break;
        }
        side = cellSide;
      }
    }
    if (side !== undefined && empty.length <= 2) visit(side, empty);
  }
}

export const colorNames = { black: "黒", white: "白", red: "赤", blue: "青" };

export function coordinate({ x, y }: Position): string {
  return `${String.fromCharCode(65 + x)}${y + 1}`;
}
