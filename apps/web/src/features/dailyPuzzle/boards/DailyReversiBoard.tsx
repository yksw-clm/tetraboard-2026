import { getLegalMoves } from "@tetraboard/reversi";
import { reversiPractice } from "../../practice/reversiPracticeGame";
import { ReversiRoomBoard } from "../../room/ReversiRoomBoard";
import { puzzleMatchMetadata } from "../dailyPuzzleBoards";
import type { DailyPuzzleBoardProps } from "../dailyPuzzlePlay";

export default function DailyReversiBoard({
  puzzle,
  state,
  canPlay,
  onMove,
}: DailyPuzzleBoardProps<"reversi">) {
  const room = reversiPractice.toRoomView({
    ...puzzleMatchMetadata(),
    game: puzzle.game,
    mode: "singles",
    players: { black: "black", white: "white" },
    humanSide: puzzle.seat,
    state,
  });
  return (
    <ReversiRoomBoard
      room={room}
      selfPlayerId={puzzle.seat}
      viewerRotation={puzzle.seat === "white" ? 2 : 0}
      game={state}
      showPlayerCards={false}
      canPlay={canPlay}
      legalMoves={canPlay ? getLegalMoves(state) : []}
      onPlaceStone={(position) => onMove({ type: "placeStone", position })}
    />
  );
}
