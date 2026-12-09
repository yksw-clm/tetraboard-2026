import { describe, expect, test } from "bun:test";
import {
  createInitialState as createFourGomoku,
  type Color as FourColor,
  type GameMode,
} from "@tetraboard/four-gomoku";
import {
  applyAction,
  createInitialState as createGomoku,
  forbiddenReasons,
  type Color as GomokuColor,
} from "@tetraboard/gomoku";
import { analyzeFourGomoku, createFourGomokuSolution } from "../generator/fourGomoku";
import { analyzeGomoku } from "../generator/gomoku";
import { createVcfSearch, fivePoints } from "../generator/vcfSearch";
import { placeStone } from "../samples";

function withStones<Color>(
  board: readonly (readonly (Color | null)[])[],
  stones: readonly (readonly [Color, readonly string[]])[],
) {
  const placed = board.map((row) => [...row]);
  for (const [color, squares] of stones) {
    for (const square of squares) {
      const { x, y } = placeStone(square).position;
      placed[y][x] = color;
    }
  }
  return placed;
}

function fourPosition(
  mode: GameMode,
  stones: readonly (readonly [FourColor, readonly string[]])[],
) {
  const state = createFourGomoku(mode);
  return { ...state, board: withStones(state.board, stones) };
}

function gomokuPosition(
  turn: GomokuColor,
  black: readonly string[],
  white: readonly string[] = [],
) {
  const state = createGomoku(true);
  return {
    ...state,
    status: "playing" as const,
    turn,
    result: null,
    board: withStones<GomokuColor>(state.board, [
      ["black", black],
      ["white", white],
    ]),
  };
}

const fourStones = ["G8", "I8", "J8", "H7", "H9", "H10"];

describe("four-gomoku puzzle analysis", () => {
  test("singles accepts exactly two winning points when the threshold is two", () => {
    const position = fourPosition("singles", [["black", ["F8", "G8", "I8"]]]);
    expect(analyzeFourGomoku(position, 2)).toEqual({
      kind: "puzzle",
      move: placeStone("H8").position,
      winningPoints: ["E8", "J8"].map((square) => placeStone(square).position),
    });
    expect(analyzeFourGomoku(position, 3)).toEqual({ kind: "no_candidate" });
  });

  test("singles accepts exactly three winning points when the threshold is three", () => {
    const position = fourPosition("singles", [
      ["black", fourStones],
      ["blue", ["K8"]],
    ]);
    expect(analyzeFourGomoku(position, 3)).toEqual({
      kind: "puzzle",
      move: placeStone("H8").position,
      winningPoints: ["H6", "F8", "H11"].map((square) => placeStone(square).position),
    });
    expect(analyzeFourGomoku(position, 4)).toEqual({ kind: "no_candidate" });
    expect(analyzeFourGomoku(position)).toEqual(analyzeFourGomoku(position, 3));
  });

  test("a threshold of four requires four winning points and creates a one-move solution", () => {
    const three = fourPosition("singles", [
      ["black", fourStones],
      ["blue", ["K8"]],
    ]);
    expect(analyzeFourGomoku(three, 4)).toEqual({ kind: "no_candidate" });

    const four = fourPosition("singles", [["black", fourStones]]);
    const analysis = analyzeFourGomoku(four, 4);
    expect(analysis).toEqual({
      kind: "puzzle",
      move: placeStone("H8").position,
      winningPoints: ["H6", "F8", "K8", "H11"].map((square) => placeStone(square).position),
    });
    if (analysis.kind !== "puzzle") throw new Error(analysis.kind);
    expect(createFourGomokuSolution(analysis)).toEqual({
      move: placeStone("H8"),
      replies: [],
      next: [],
    });
  });

  test("doubles accepts three mixed-color winning points", () => {
    const position = fourPosition("doubles", [
      ["black", ["G8", "J8", "H7", "H10"]],
      ["red", ["I8", "H9"]],
      ["blue", ["K8"]],
    ]);
    const analysis = analyzeFourGomoku(position);
    expect(analysis).toEqual({
      kind: "puzzle",
      move: placeStone("H8").position,
      winningPoints: ["H6", "F8", "H11"].map((square) => placeStone(square).position),
    });
    if (analysis.kind !== "puzzle") throw new Error(analysis.kind);
    expect(createFourGomokuSolution(analysis)).toEqual({
      move: placeStone("H8"),
      replies: [],
      next: [],
    });
  });

  test("rejects a singles opponent's immediate five", () => {
    const position = fourPosition("singles", [
      ["black", fourStones],
      ["blue", ["A1", "B1", "C1", "D1"]],
    ]);
    expect(analyzeFourGomoku(position)).toEqual({ kind: "opponent_threat" });
  });

  test("accepts a first move that blocks the opponent's only five point", () => {
    const position = fourPosition("singles", [
      ["black", fourStones],
      ["white", ["D4", "E5", "F6", "G7"]],
      ["red", ["C3"]],
    ]);
    expect(analyzeFourGomoku(position)).toMatchObject({
      kind: "puzzle",
      move: placeStone("H8").position,
    });
  });

  test("rejects a doubles threat the two opponents can finish together", () => {
    const position = fourPosition("doubles", [
      ["black", fourStones],
      ["white", ["A1", "C1"]],
      ["blue", ["B1"]],
    ]);
    expect(analyzeFourGomoku(position)).toEqual({ kind: "opponent_threat" });
  });

  test("rejects two qualifying first moves", () => {
    const position = fourPosition("singles", [
      ["black", ["C4", "E4", "F4", "D3", "D5", "D6", "K12", "M12", "N12", "L11", "L13", "L14"]],
    ]);
    expect(analyzeFourGomoku(position)).toEqual({ kind: "multiple_candidates" });
  });

  test("rejects an immediate five or a singles player who has already finished", () => {
    const position = fourPosition("singles", [["black", ["A1", "B1", "C1", "D1"]]]);
    expect(analyzeFourGomoku(position)).toEqual({ kind: "immediate_five" });
    expect(analyzeFourGomoku({ ...position, completedColors: ["red"] })).toEqual({
      kind: "fewer_than_four_players",
    });
  });
});

describe("gomoku VCF analysis", () => {
  test("rejects a shortest three-ply VCF", () => {
    const position = gomokuPosition("black", ["F8", "G8", "I8"]);
    expect(analyzeGomoku(position)).toEqual({ kind: "shorter_vcf" });
  });

  test("finds a unique shortest five-ply VCF", () => {
    const position = gomokuPosition(
      "white",
      ["K4", "G6", "J8", "F9", "H9", "L9", "G10", "L10", "E11", "C12", "E13", "J13", "G14", "F15"],
      ["F5", "J5", "I6", "H7", "G8", "J9", "I10", "J10", "K10", "J11", "I12", "J12", "H13"],
    );
    expect(analyzeGomoku(position)).toEqual({
      kind: "puzzle",
      solverMoves: 3,
      solution: {
        move: placeStone("I8"),
        replies: [placeStone("L11")],
        next: [
          {
            move: placeStone("I9"),
            replies: [placeStone("I7")],
            next: [{ move: placeStone("I11"), replies: [], next: [] }],
          },
        ],
      },
    });
  });

  test("rejects a shortest seven-ply VCF", () => {
    const position = gomokuPosition(
      "white",
      [
        "I3",
        "I4",
        "F6",
        "K6",
        "L6",
        "E7",
        "H7",
        "F8",
        "G8",
        "I8",
        "J8",
        "F9",
        "G9",
        "I9",
        "H10",
        "I10",
        "J10",
      ],
      [
        "H2",
        "G5",
        "K5",
        "D6",
        "G6",
        "H6",
        "I6",
        "F7",
        "G7",
        "K7",
        "H8",
        "H9",
        "G10",
        "K10",
        "G11",
        "I11",
      ],
    );
    expect(analyzeGomoku(position)).toEqual({ kind: "longer_vcf" });
  });

  test("rejects a second winning four", () => {
    const position = gomokuPosition("black", ["F8", "G8", "H8"]);
    expect(analyzeGomoku(position)).toEqual({ kind: "shorter_vcf" });
  });

  test("rejects a separate five-ply VCF even when the three-ply VCF is unique", () => {
    const position = gomokuPosition(
      "black",
      ["F12", "G12", "I12", "C3", "D3", "E3", "B4", "B5"],
      ["A3", "G3"],
    );
    const search = createVcfSearch("black", true);
    expect(search.winningMoves(position.board, 2).map(({ move }) => move)).toEqual([
      placeStone("H12").position,
    ]);
    expect(search.winningMoves(position.board, 3).map(({ move }) => move)).toContainEqual(
      placeStone("B3").position,
    );
    expect(analyzeGomoku(position)).toEqual({ kind: "shorter_vcf" });
  });

  test("checks for alternate winning fours when a single winning five is available", () => {
    const position = gomokuPosition("white", ["D8"], ["E8", "F8", "G8", "H8", "H5", "H7"]);
    const search = createVcfSearch("white", true);
    expect(search.winningMoves(position.board, 1)).toEqual([
      { kind: "five", move: placeStone("I8").position },
    ]);
    expect(search.winningMoves(position.board, 2).map(({ move }) => move)).toContainEqual(
      placeStone("H6").position,
    );
  });

  test("counts a forbidden black block as a win but rejects it as a puzzle", () => {
    const position = gomokuPosition(
      "white",
      ["D5", "D6", "D7", "D9", "D10", "F8"],
      ["B8", "C8", "E8"],
    );
    const attack = applyAction(position, placeStone("A8"));
    if (!attack.ok) throw new Error(attack.reason);
    expect(fivePoints(attack.state, "white")).toEqual([placeStone("D8").position]);
    expect(forbiddenReasons(attack.state.board, placeStone("D8").position)).toContain("overline");
    expect(createVcfSearch("white", true).winningMoves(position.board, 2)).toEqual([
      { kind: "unblockable", move: placeStone("A8").position },
    ]);
    expect(analyzeGomoku(position)).toEqual({ kind: "shorter_vcf" });
  });

  test("five points respect exact black fives and white overlines", () => {
    const position = gomokuPosition(
      "black",
      ["A1", "B1", "C1", "E1", "F1"],
      ["A3", "B3", "C3", "E3", "F3"],
    );
    expect(fivePoints(position, "black")).toEqual([]);
    expect(fivePoints(position, "white")).toEqual([placeStone("D3").position]);
  });
});
