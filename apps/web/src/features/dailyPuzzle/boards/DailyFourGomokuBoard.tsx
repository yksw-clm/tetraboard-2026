import { fourGomokuPractice } from "../../practice/fourGomokuPracticeGame";
import { FourGomokuRoomBoard } from "../../room/FourGomokuRoomBoard";
import { puzzleMatchMetadata } from "../dailyPuzzleBoards";
import type { DailyPuzzleBoardProps } from "../dailyPuzzlePlay";

export default function DailyFourGomokuBoard({
  puzzle,
  state,
  canPlay,
  onMove,
}: DailyPuzzleBoardProps<"four-gomoku">) {
  const room = fourGomokuPractice.toRoomView({
    ...puzzleMatchMetadata(),
    game: puzzle.game,
    mode: state.mode,
    players: { black: "black", white: "white", red: "red", blue: "blue" },
    humanSide: puzzle.seat,
    state,
  });
  return (
    <FourGomokuRoomBoard
      room={room}
      selfPlayerId={puzzle.seat}
      game={state}
      showPlayerCards={false}
      canPlay={canPlay}
      onPlaceStone={(position) => onMove({ type: "placeStone", position })}
    />
  );
}
