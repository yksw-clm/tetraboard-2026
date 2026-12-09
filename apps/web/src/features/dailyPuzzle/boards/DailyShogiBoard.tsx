import { shogiPractice } from "../../practice/shogiPracticeGame";
import { ShogiRoomBoard } from "../../room/ShogiRoomBoard";
import { ShogiRoomAppearance } from "../../room/ShogiRoomAppearance";
import { displayShogiGameForRoom } from "../../room/standardShogiRoomPresentation";
import { puzzleMatchMetadata } from "../dailyPuzzleBoards";
import type { DailyPuzzleBoardProps } from "../dailyPuzzlePlay";

export default function DailyShogiBoard({
  puzzle,
  state,
  canPlay,
  onMove,
}: DailyPuzzleBoardProps<"shogi">) {
  const view = shogiPractice.toRoomView({
    ...puzzleMatchMetadata(),
    game: puzzle.game,
    mode: "singles",
    humanSide: puzzle.seat,
    state,
  });
  const room = view.status === "playing" ? { ...view, positionRevision: state.moveNumber } : view;
  return (
    <ShogiRoomAppearance standard>
      <ShogiRoomBoard
        room={room}
        selfPlayerId={state.players[puzzle.seat]}
        game={displayShogiGameForRoom(room)}
        showPlayerCards={false}
        canPlay={canPlay}
        onAction={onMove}
      />
    </ShogiRoomAppearance>
  );
}
