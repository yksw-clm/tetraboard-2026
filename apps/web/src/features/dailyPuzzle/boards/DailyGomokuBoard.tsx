import { gomokuPractice } from "../../practice/gomokuPracticeGame";
import { GomokuRoomBoard } from "../../room/GomokuRoomBoard";
import { puzzleMatchMetadata } from "../dailyPuzzleBoards";
import type { DailyPuzzleBoardProps } from "../dailyPuzzlePlay";

export default function DailyGomokuBoard({
  puzzle,
  state,
  canPlay,
  onMove,
}: DailyPuzzleBoardProps<"gomoku">) {
  const room = gomokuPractice.toRoomView({
    ...puzzleMatchMetadata(),
    game: puzzle.game,
    mode: "singles",
    players: { black: "black", white: "white" },
    humanSide: puzzle.seat,
    state,
  });
  return (
    <GomokuRoomBoard
      room={room}
      selfPlayerId={puzzle.seat}
      game={state}
      showPlayerCards={false}
      canPlay={canPlay}
      onPlaceStone={(position) => onMove({ type: "placeStone", position })}
    />
  );
}
