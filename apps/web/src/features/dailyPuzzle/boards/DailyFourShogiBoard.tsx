import { fourShogiPractice } from "../../practice/fourShogiPracticeGame";
import { FourShogiRoomBoard } from "../../room/FourShogiRoomBoard";
import { ShogiRoomAppearance } from "../../room/ShogiRoomAppearance";
import { displayShogiGameForRoom } from "../../room/fourShogiRoomPresentation";
import { puzzleMatchMetadata } from "../dailyPuzzleBoards";
import type { DailyPuzzleBoardProps } from "../dailyPuzzlePlay";

export default function DailyFourShogiBoard({
  puzzle,
  state,
  canPlay,
  onMove,
}: DailyPuzzleBoardProps<"four-shogi">) {
  const view = fourShogiPractice.toRoomView({
    ...puzzleMatchMetadata(),
    game: puzzle.game,
    mode: state.mode,
    humanSide: puzzle.seat,
    state,
    eliminatedHands: {},
  });
  const room = view.status === "playing" ? { ...view, positionRevision: state.moveNumber } : view;
  return (
    <ShogiRoomAppearance>
      <FourShogiRoomBoard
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
