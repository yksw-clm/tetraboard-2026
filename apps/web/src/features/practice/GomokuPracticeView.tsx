import type { Position } from "@tetraboard/gomoku";
import type { GomokuRoom } from "@tetraboard/protocol";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { gameThemes } from "../../shared/ui/appTheme";
import { GomokuRoomBoard } from "../room/GomokuRoomBoard";
import { GomokuResult } from "../room/GomokuResult";
import { useGomokuReplay } from "../room/gomokuReplay";
import { createGomokuCpuClient } from "./gomokuCpuClient";
import {
  gomokuPractice,
  gomokuPracticeStorage,
  type GomokuPracticeMatch,
} from "./gomokuPracticeGame";
import { PracticeRoomShell } from "./PracticeRoomShell";
import { practiceBoardMotion, usePracticeRoom } from "./practicePresentation";
import type { PracticeViewProps } from "./practiceViews";
import { usePractice, type PracticeSession } from "./usePractice";

export default function GomokuPracticeView(props: PracticeViewProps) {
  const session = usePractice(props, gomokuPractice, gomokuPracticeStorage, createGomokuCpuClient);
  const { room, registered } = usePracticeRoom(session?.match, gomokuPractice.toRoomView);
  if (!session || !room)
    return <AppPageLoading theme={gameThemes["gomoku"]} message="練習対局を復元しています…" />;
  return (
    <PracticeRound key={session.match.id} session={session} room={room} registered={registered} />
  );
}

function PracticeRound({
  session,
  room,
  registered,
}: {
  session: PracticeSession<GomokuPracticeMatch, { type: "placeStone"; position: Position }>;
  room: GomokuRoom;
  registered: boolean;
}) {
  const replay = useGomokuReplay(room.lastRound);
  const { match } = session;
  const selfPlayerId = match.players[match.humanSide];
  return (
    <PracticeRoomShell
      room={room}
      session={session}
      registered={registered}
      replay={replay}
      result={room.lastRound && <GomokuResult lastRound={room.lastRound} showTimeControl={false} />}
      board={
        <GomokuRoomBoard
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
