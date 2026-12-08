import type { Position } from "@tetraboard/four-gomoku";
import type { FourGomokuRoom } from "@tetraboard/protocol";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { gameThemes } from "../../shared/ui/appTheme";
import { FourGomokuRoomBoard } from "../room/FourGomokuRoomBoard";
import { FourGomokuResult } from "../room/FourGomokuResult";
import { useFourGomokuReplay } from "../room/fourGomokuReplay";
import { createFourGomokuCpuClient } from "./fourGomokuCpuClient";
import {
  fourGomokuPractice,
  fourGomokuPracticeStorage,
  type FourGomokuPracticeMatch,
} from "./fourGomokuPracticeGame";
import { PracticeRoomShell } from "./PracticeRoomShell";
import { practiceBoardMotion, usePracticeRoom } from "./practicePresentation";
import type { PracticeViewProps } from "./practiceViews";
import { usePractice, type PracticeSession } from "./usePractice";

export default function FourGomokuPracticeView(props: PracticeViewProps) {
  const session = usePractice(
    props,
    fourGomokuPractice,
    fourGomokuPracticeStorage,
    createFourGomokuCpuClient,
  );
  const { room, registered } = usePracticeRoom(session?.match, fourGomokuPractice.toRoomView);
  if (!session || !room)
    return <AppPageLoading theme={gameThemes["four-gomoku"]} message="練習対局を復元しています…" />;
  return (
    <PracticeRound key={session.match.id} session={session} room={room} registered={registered} />
  );
}

function PracticeRound({
  session,
  room,
  registered,
}: {
  session: PracticeSession<FourGomokuPracticeMatch, { type: "placeStone"; position: Position }>;
  room: FourGomokuRoom;
  registered: boolean;
}) {
  const replay = useFourGomokuReplay(room.lastRound);
  const { match } = session;
  const selfPlayerId = match.players[match.humanSide];
  return (
    <PracticeRoomShell
      room={room}
      session={session}
      registered={registered}
      replay={replay}
      result={
        room.lastRound && <FourGomokuResult lastRound={room.lastRound} showTimeControl={false} />
      }
      board={
        <FourGomokuRoomBoard
          room={room}
          selfPlayerId={selfPlayerId}
          replay={replay}
          showReadyBadge={false}
          game={match.state}
          motion={practiceBoardMotion(match, replay)}
          canPlay={session.canPlay}
          onPlaceStone={(position) => session.handleAction({ type: "placeStone", position })}
        />
      }
    />
  );
}
