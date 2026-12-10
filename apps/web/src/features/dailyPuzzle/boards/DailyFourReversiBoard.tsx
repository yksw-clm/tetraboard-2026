import { getLegalMoves } from "@tetraboard/four-reversi";
import { fourReversiPractice } from "../../practice/fourReversiPracticeGame";
import { FourReversiRoomBoard } from "../../room/FourReversiRoomBoard";
import { puzzleMatchMetadata } from "../dailyPuzzleBoards";
import type { DailyPuzzleBoardProps } from "../dailyPuzzlePlay";

export default function DailyFourReversiBoard({
  puzzle,
  state,
  canPlay,
  onMove,
}: DailyPuzzleBoardProps<"four-reversi">) {
  const room = fourReversiPractice.toRoomView({
    ...puzzleMatchMetadata(),
    game: puzzle.game,
    mode: state.mode,
    players: { black: "black", white: "white", red: "red", blue: "blue" },
    humanSide: puzzle.seat,
    state,
  });
  return (
    <FourReversiRoomBoard
      room={room}
      selfPlayerId={puzzle.seat}
      game={state}
      showPlayerCards={false}
      canPlay={canPlay}
      legalMoves={canPlay ? getLegalMoves(state) : []}
      onPlaceStone={(position) => onMove({ type: "placeStone", position })}
    />
  );
}
