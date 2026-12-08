import { getLegalMoves, type Position } from "@tetraboard/four-reversi";
import type { FourReversiRoom } from "@tetraboard/protocol";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { gameThemes } from "../../shared/ui/appTheme";
import { FourReversiRoomBoard } from "../room/FourReversiRoomBoard";
import { GameResultView } from "../room/GameResultView";
import { useRoomReplay } from "../room/useRoomReplay";
import { createFourReversiCpuClient } from "./fourReversiCpuClient";
import {
  fourReversiPractice,
  fourReversiPracticeStorage,
  type FourReversiPracticeMatch,
} from "./fourReversiPracticeGame";
import { PracticeRoomShell } from "./PracticeRoomShell";
import { practiceBoardMotion, usePracticeRoom } from "./practicePresentation";
import type { PracticeViewProps } from "./practiceViews";
import { usePractice, type PracticeSession } from "./usePractice";

export default function FourReversiPracticeView(props: PracticeViewProps) {
  const session = usePractice(
    props,
    fourReversiPractice,
    fourReversiPracticeStorage,
    createFourReversiCpuClient,
  );
  const { room, registered } = usePracticeRoom(session?.match, fourReversiPractice.toRoomView);
  if (!session || !room)
    return (
      <AppPageLoading theme={gameThemes["four-reversi"]} message="練習対局を復元しています…" />
    );
  return (
    <PracticeRound key={session.match.id} session={session} room={room} registered={registered} />
  );
}

function PracticeRound({
  session,
  room,
  registered,
}: {
  session: PracticeSession<FourReversiPracticeMatch, { type: "placeStone"; position: Position }>;
  room: FourReversiRoom;
  registered: boolean;
}) {
  const replay = useRoomReplay(room);
  const { match } = session;
  const selfPlayerId = match.players[match.humanSide];
  return (
    <PracticeRoomShell
      room={room}
      session={session}
      registered={registered}
      replay={replay}
      result={room.lastRound && <GameResultView lastRound={room.lastRound} />}
      board={
        <FourReversiRoomBoard
          room={room}
          selfPlayerId={selfPlayerId}
          replay={replay}
          showReadyBadge={false}
          game={match.state}
          legalMoves={session.canPlay ? getLegalMoves(match.state) : []}
          motion={practiceBoardMotion(match, replay)}
          canPlay={session.canPlay}
          onPlaceStone={(position) => session.handleAction({ type: "placeStone", position })}
        />
      }
    />
  );
}
