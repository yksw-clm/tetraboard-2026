import {
  applyAction as applyFourGomoku,
  createInitialState as createFourGomoku,
} from "@tetraboard/four-gomoku";
import { createInitialState as createFourReversi } from "@tetraboard/four-reversi";
import { createInitialState as createFourShogi } from "@tetraboard/four-shogi";
import { applyAction as applyGomoku, createInitialState as createGomoku } from "@tetraboard/gomoku";
import { createInitialState as createReversi } from "@tetraboard/reversi";
import { createInitialState as createShogi } from "@tetraboard/shogi";
import type { DailyPuzzle } from "../src";

function position(square: string) {
  return { x: square.charCodeAt(0) - 65, y: Number(square.slice(1)) - 1 };
}

export function movePiece(from: string, to: string, promote = false) {
  return { type: "movePiece" as const, from: position(from), to: position(to), promote };
}

export function placeStone(square: string) {
  return { type: "placeStone" as const, position: position(square) };
}

function shogiBoard<Side extends string, Kind extends string>(
  pieces: readonly [square: string, side: Side, kind: Kind][],
) {
  const board = Array.from({ length: 9 }, () =>
    Array<{ id: number; side: Side; kind: Kind; promoted: boolean } | null>(9).fill(null),
  );
  for (const [index, [square, side, kind]] of pieces.entries()) {
    const { x, y } = position(square);
    board[y][x] = { id: index + 1, side, kind, promoted: false };
  }
  return { board, nextPieceId: pieces.length + 1 };
}

function reversiBoard<Cell>(rows: readonly string[], cells: Record<string, Cell>): Cell[][] {
  return rows.map((row) => Array.from(row, (symbol) => cells[symbol]));
}

function playSetup<State>(
  state: State,
  squares: readonly string[],
  applyAction: (
    state: State,
    action: ReturnType<typeof placeStone>,
  ) => { ok: true; state: State } | { ok: false; reason: string },
): State {
  for (const square of squares) {
    const result = applyAction(state, placeStone(square));
    if (!result.ok) throw new Error(`見本の配置 ${square}: ${result.reason}`);
    state = result.state;
  }
  return state;
}

export const shogiPuzzle: DailyPuzzle<"shogi"> = {
  game: "shogi",
  initialState: {
    ...createShogi({ players: { south: "s", north: "n" } }),
    ...shogiBoard([
      ["E9", "south", "king"],
      ["A1", "north", "king"],
      ["C3", "south", "rook"],
      ["D5", "south", "rook"],
      ["E3", "south", "knight"],
    ]),
    repetitions: {},
  },
  seat: "south",
  prompt: "3手で詰ませてください。",
  explanation: "A3に飛車を成って王をB1に追い、もう一枚の飛車をD1に成って詰ませます。",
  solution: [
    {
      move: movePiece("C3", "A3", true),
      replies: [movePiece("A1", "B1")],
      next: [{ move: movePiece("D5", "D1", true), replies: [], next: [] }],
    },
  ],
};

export const fourShogiPuzzle: DailyPuzzle<"four-shogi"> = {
  game: "four-shogi",
  initialState: {
    ...createFourShogi({
      mode: "singles",
      players: { south: "s", west: "w", north: "n", east: "e" },
    }),
    ...shogiBoard([
      ["A9", "south", "king"],
      ["A1", "west", "king"],
      ["E1", "north", "king"],
      ["I9", "east", "king"],
      ["I5", "south", "rook"],
      ["I7", "south", "gold"],
      ["H8", "south", "gold"],
    ]),
    repetitions: {},
  },
  seat: "south",
  prompt: "1手で相手を詰ませてください。",
  explanation: "I7の金をH7に動かすと飛車が東の王に利き、金が逃げ道をふさぎます。",
  solution: [{ move: movePiece("I7", "H7"), replies: [], next: [] }],
};

export const reversiPuzzle: DailyPuzzle<"reversi"> = {
  game: "reversi",
  initialState: {
    ...createReversi(),
    board: reversiBoard(
      [
        "KKKKKKKK",
        "KKKKKKKK",
        "WKKKKKKK",
        ".WKKKKKK",
        "WKWKWWKK",
        "KKKKWKKK",
        "WKKKKWKK",
        ".KKKKKWK",
      ],
      { K: "black", W: "white", ".": null } as const,
    ),
    moveNumber: 58,
    lastMove: position("G8"),
  },
  seat: "black",
  prompt: "黒の最善手を指してください。",
  explanation: "A8に置くと、残るA4も黒が続けて打てます。",
  solution: [{ move: placeStone("A8"), replies: [], next: [] }],
};

export const fourReversiPuzzle: DailyPuzzle<"four-reversi"> = {
  game: "four-reversi",
  initialState: {
    ...createFourReversi("singles"),
    board: reversiBoard(
      [
        "WKBBBBBR",
        ".WKBBBBB",
        ".RWRRRBK",
        "RBRRRKBW",
        "RKRKWKBR",
        "RRRWKWB.",
        "RRWWW.B.",
        "RWWWB...",
      ],
      { K: "black", W: "white", R: "red", B: "blue", ".": null } as const,
    ),
    moveNumber: 48,
    lastMove: position("G7"),
  },
  seat: "black",
  prompt: "残り8手で1位になってください。",
  explanation: "黒はA3とG8に置き、8手で盤面が埋まったときに17枚で単独1位になります。",
  solution: [
    {
      move: placeStone("A3"),
      replies: [placeStone("H6"), placeStone("F7"), placeStone("H7")],
      next: [
        {
          move: placeStone("G8"),
          replies: [placeStone("F8"), placeStone("A2"), placeStone("H8")],
          next: [],
        },
      ],
    },
  ],
};

export const gomokuPuzzle: DailyPuzzle<"gomoku"> = {
  game: "gomoku",
  initialState: playSetup(
    createGomoku(true),
    ["F8", "D8", "G8", "J8", "H8", "A1", "E9", "C1", "E10", "E1"],
    applyGomoku,
  ),
  seat: "black",
  prompt: "黒の四を続けて五連を作ってください。",
  explanation: "E8の四をI8で止められても、E7で両端が空いた四を作れます。",
  solution: [
    {
      move: placeStone("E8"),
      replies: [placeStone("I8")],
      next: [
        {
          move: placeStone("E7"),
          replies: [placeStone("E6")],
          next: [{ move: placeStone("E11"), replies: [], next: [] }],
        },
      ],
    },
  ],
};

export const fourGomokuPuzzle: DailyPuzzle<"four-gomoku"> = {
  game: "four-gomoku",
  initialState: playSetup(
    createFourGomoku("singles"),
    [
      "G8",
      "A1",
      "A3",
      "A14",
      "I8",
      "C1",
      "C3",
      "C14",
      "J8",
      "E1",
      "E3",
      "E14",
      "H7",
      "G1",
      "G3",
      "G14",
      "H9",
      "I1",
      "I3",
      "I14",
      "H10",
      "K1",
      "K3",
      "K14",
    ],
    applyFourGomoku,
  ),
  seat: "black",
  prompt: "黒の2手で五連を作り、1位を取ってください。",
  explanation: "H8で両端が空いた四を縦横に作ると、3人が1か所ずつふさいでも五連の完成点が残ります。",
  solution: [
    {
      move: placeStone("H8"),
      replies: [placeStone("F8"), placeStone("K8"), placeStone("H6")],
      next: [{ move: placeStone("H11"), replies: [], next: [] }],
    },
  ],
};
