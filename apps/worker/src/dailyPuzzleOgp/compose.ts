import type { DailyPuzzle } from "@tetraboard/daily-puzzle";
import { handPieceKinds, type Hand, type Piece } from "@tetraboard/shogi";
import { glyphs, layout, pieceNames } from "./layout";
import { decodePng, encodePng, type Image } from "./png";

function blend(
  target: Image,
  source: Image,
  sx: number,
  sy: number,
  width: number,
  height: number,
  dx: number,
  dy: number,
) {
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = ((sy + y) * source.width + sx + x) * 4;
      const to = ((dy + y) * target.width + dx + x) * 4;
      if (dx + x < 0 || dx + x >= target.width || dy + y < 0 || dy + y >= target.height) continue;
      const alpha = source.pixels[from + 3]!;
      for (let c = 0; c < 3; c++)
        target.pixels[to + c] = Math.round(
          (source.pixels[from + c]! * alpha + target.pixels[to + c]! * (255 - alpha)) / 255,
        );
      target.pixels[to + 3] = 255;
    }
}
function pieceIndex(piece: Pick<Piece, "kind" | "promoted">): number {
  const name =
    piece.kind === "king"
      ? "king2"
      : !piece.promoted
        ? piece.kind
        : piece.kind === "rook"
          ? "dragon"
          : piece.kind === "bishop"
            ? "horse"
            : `prom_${piece.kind}`;
  const index = pieceNames.indexOf(name as (typeof pieceNames)[number]);
  if (index < 0) throw new Error("Unsupported piece");
  return index;
}
function text(
  base: Image,
  value: string,
  image: Image,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  [...value].forEach((char, index) => {
    const glyph = glyphs.indexOf(char);
    if (glyph < 0) throw new Error("Unsupported glyph");
    blend(base, image, glyph * width, 0, width, height, x + index * width, y);
  });
}

function drawBoard(base: Image, pieces: Image, puzzle: DailyPuzzle<"shogi">) {
  const { board } = puzzle.initialState;
  const flipped = puzzle.seat === "north";
  for (let y = 0; y < 9; y++)
    for (let x = 0; x < 9; x++) {
      const piece = board[y]?.[x];
      if (!piece) continue;
      const facingDown = piece.side !== puzzle.seat;
      blend(
        base,
        pieces,
        pieceIndex(piece) * layout.cell,
        facingDown ? layout.cell : 0,
        layout.cell,
        layout.cell,
        layout.boardX + (flipped ? 8 - x : x) * layout.cell,
        layout.boardY + (flipped ? 8 - y : y) * layout.cell,
      );
    }
}

export function handPlacements(hand: Hand) {
  let x = layout.handX;
  return handPieceKinds.flatMap((kind) => {
    const count = hand[kind];
    if (!count) return [];
    const digits = count >= 2 ? String(count) : "";
    const placement = { kind, x, digits, numberX: x + layout.cell };
    x += layout.cell + digits.length * layout.smallWidth + layout.handGap;
    return [placement];
  });
}

export async function composeDailyPuzzlePng(
  files: Uint8Array[],
  number: number,
  puzzle: DailyPuzzle<"shogi">,
): Promise<Uint8Array> {
  const [base, numbers, small, pieces] = await Promise.all(files.map(decodePng));
  if (!base || !numbers || !small || !pieces) throw new Error("Missing image");
  text(
    base,
    `#${number}`,
    numbers,
    layout.numberX,
    layout.numberY,
    layout.numberWidth,
    layout.numberHeight,
  );
  drawBoard(base, pieces, puzzle);
  const { hands } = puzzle.initialState;
  for (const { kind, x, digits, numberX } of handPlacements(hands[puzzle.seat])) {
    blend(
      base,
      pieces,
      pieceIndex({ kind, promoted: false }) * layout.cell,
      0,
      layout.cell,
      layout.cell,
      x,
      layout.handY,
    );
    if (digits)
      text(
        base,
        digits,
        small,
        numberX,
        layout.handY + layout.handNumberOffsetY,
        layout.smallWidth,
        layout.smallHeight,
      );
  }
  return encodePng(base);
}
