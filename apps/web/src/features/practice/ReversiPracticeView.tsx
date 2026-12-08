import { getLegalMoves, type Position } from "@tetraboard/reversi";
import type { ReversiRoom } from "@tetraboard/protocol";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { gameThemes } from "../../shared/ui/appTheme";
import { ReversiRoomBoard } from "../room/ReversiRoomBoard";
import { ReversiResult } from "../room/ReversiResult";
import { useReversiReplay } from "../room/reversiReplay";
import { createReversiCpuClient } from "./reversiCpuClient";
import {
  reversiPractice,
  reversiPracticeStorage,
  type ReversiPracticeMatch,
} from "./reversiPracticeGame";
import { PracticeRoomShell } from "./PracticeRoomShell";
import { practiceBoardMotion, usePracticeRoom } from "./practicePresentation";
import type { PracticeViewProps } from "./practiceViews";
import { usePractice, type PracticeSession } from "./usePractice";

export default function ReversiPracticeView(props: PracticeViewProps) {
  const session = usePractice(
    props,
    reversiPractice,
    reversiPracticeStorage,
    createReversiCpuClient,
  );
  const { room, registered } = usePracticeRoom(session?.match, reversiPractice.toRoomView);
  if (!session || !room)
    return <AppPageLoading theme={gameThemes["reversi"]} message="練習対局を復元しています…" />;
  return (
    <PracticeRound key={session.match.id} session={session} room={room} registered={registered} />
  );
}

function PracticeRound({
  session,
  room,
  registered,
}: {
  session: PracticeSession<ReversiPracticeMatch, { type: "placeStone"; position: Position }>;
  room: ReversiRoom;
  registered: boolean;
}) {
  const replay = useReversiReplay(room.lastRound);
  const { match } = session;
  const selfPlayerId = match.players[match.humanSide];
  return (
    <PracticeRoomShell
      room={room}
      session={session}
      registered={registered}
      replay={replay}
      result={room.lastRound && <ReversiResult lastRound={room.lastRound} selfId={selfPlayerId} />}
      board={
        <ReversiRoomBoard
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
