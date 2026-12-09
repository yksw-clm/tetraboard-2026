import { useCallback } from "react";
import type { FourShogiAction } from "@tetraboard/four-shogi/game";
import type { FourShogiRoom } from "@tetraboard/protocol";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { FourShogiRoomBoard } from "../room/FourShogiRoomBoard";
import { FourShogiGameResultView } from "../room/FourShogiGameResultView";
import { ShogiRoomAppearance } from "../room/ShogiRoomAppearance";
import { displayShogiGameForRoom } from "../room/fourShogiRoomPresentation";
import { useEventRoomReplay } from "../room/useEventRoomReplay";
import { fourShogiPractice, type PracticeMatch } from "./fourShogiPracticeGame";
import { createFourShogiCpuClient } from "./fourShogiCpuClient";
import * as fourShogiPracticeStorage from "./fourShogiPracticeStorage";
import { PracticeRoomShell } from "./PracticeRoomShell";
import { practiceBoardMotion, usePracticeRoom } from "./practicePresentation";
import type { PracticeViewProps } from "./practiceViews";
import { usePractice, type PracticeSession } from "./usePractice";

export default function FourShogiPracticeView(props: PracticeViewProps) {
  const session = usePractice(
    props,
    fourShogiPractice,
    fourShogiPracticeStorage,
    createFourShogiCpuClient,
  );
  const { room, registered } = usePracticeRoom(session?.match, fourShogiPractice.toRoomView);
  if (!session || !room)
    return <AppPageLoading theme="four-shogi" message="練習対局を復元しています…" />;
  return (
    <PracticeRound key={session.match.id} session={session} room={room} registered={registered} />
  );
}

function PracticeRound({
  session,
  room,
  registered,
}: {
  session: PracticeSession<PracticeMatch, FourShogiAction>;
  room: FourShogiRoom;
  registered: boolean;
}) {
  const { match } = session;
  const selfPlayerId = match.state.players[match.humanSide];
  const playing = room.status === "playing";
  const fetchReplay = useCallback(
    async ({ signal }: { signal: AbortSignal }) => {
      const { buildPracticeReplay } = await import("./fourShogiPracticeReplay");
      signal.throwIfAborted();
      return buildPracticeReplay(match, signal);
    },
    [match],
  );
  const replay = useEventRoomReplay(room, fetchReplay);
  return (
    <ShogiRoomAppearance>
      <PracticeRoomShell
        room={room}
        session={session}
        registered={registered}
        replay={replay}
        inCheck={playing && room.checkState[room.game.turn]}
        result={
          room.lastRound && <FourShogiGameResultView lastRound={room.lastRound} replay={replay} />
        }
        board={
          <FourShogiRoomBoard
            room={room}
            selfPlayerId={selfPlayerId}
            replay={replay}
            showReadyBadge={false}
            game={displayShogiGameForRoom(room)}
            eliminatedHands={match.eliminatedHands}
            motion={practiceBoardMotion(match, replay)}
            canPlay={session.canPlay}
            promotionContext={
              playing
                ? {
                    instanceId: room.instanceId,
                    playerId: selfPlayerId,
                    roundId: room.roundId,
                    positionRevision: room.positionRevision,
                    side: match.humanSide,
                    confirmed: true,
                  }
                : undefined
            }
            onAction={session.handleAction}
          />
        }
      />
    </ShogiRoomAppearance>
  );
}
