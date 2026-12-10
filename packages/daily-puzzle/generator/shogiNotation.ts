import { shogiMoveNotation, type NotationMove } from "@tetraboard/shogi-ui/notation";
import type { PuzzleAction, PuzzleState } from "../src";

type State = Extract<PuzzleState<"shogi" | "four-shogi">, { status: "playing" }>;
type Action = PuzzleAction<"shogi" | "four-shogi">;

export function moveNotation(
  state: State,
  action: Action,
  legalActions: readonly Action[],
  previousDestination: Action["to"] | null = null,
): string {
  const piece =
    action.type === "dropPiece"
      ? { kind: action.pieceKind, promoted: false }
      : state.board[action.from.y][action.from.x];
  if (!piece) throw new Error("Missing piece for puzzle notation");
  const legalMoves: NotationMove[] =
    action.type === "dropPiece"
      ? []
      : legalActions.flatMap((candidate) => {
          if (candidate.type !== "movePiece") return [];
          const source = state.board[candidate.from.y][candidate.from.x];
          if (!source) throw new Error("Missing piece for legal move notation");
          return [{ action: candidate, piece: source }];
        });
  return shogiMoveNotation({
    action,
    piece,
    legalMoves,
    previousDestination,
    side: state.turn,
    allowDragonStraight: "mode" in state,
  });
}
