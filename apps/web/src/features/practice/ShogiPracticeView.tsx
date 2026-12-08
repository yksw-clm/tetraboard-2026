import { useCallback, useState } from "react";
import type { ShogiGameAction } from "@tetraboard/shogi/definition";
import type { ShogiRoom } from "@tetraboard/protocol";
import { AppButton } from "../../shared/ui/AppButton";
import { ShogiDeclarationDialog } from "../room/ShogiDeclarationDialog";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { ShogiRoomBoard } from "../room/ShogiRoomBoard";
import { ShogiResult } from "../room/ShogiResult";
import { ShogiRoomAppearance } from "../room/ShogiRoomAppearance";
import { displayShogiGameForRoom } from "../room/standardShogiRoomPresentation";
import { useEventRoomReplay } from "../room/useEventRoomReplay";
import { shogiPractice, type ShogiPracticeMatch } from "./shogiPracticeGame";
import { createShogiCpuClient } from "./shogiCpuClient";
import { shogiPracticeStorage } from "./shogiPracticeStorage";
import { PracticeRoomShell } from "./PracticeRoomShell";
import { practiceBoardMotion, usePracticeRoom } from "./practicePresentation";
import type { PracticeViewProps } from "./practiceViews";
import { usePractice, type PracticeSession } from "./usePractice";

export default function ShogiPracticeView(props: PracticeViewProps) {
  const session = usePractice(props, shogiPractice, shogiPracticeStorage, createShogiCpuClient);
  const { room, registered } = usePracticeRoom(session?.match, shogiPractice.toRoomView);
  if (!session || !room)
    return <AppPageLoading theme="shogi" message="練習対局を復元しています…" />;
  return (
    <PracticeRound key={session.match.id} session={session} room={room} registered={registered} />
  );
}

function PracticeRound({
  session,
  room,
  registered,
}: {
  session: PracticeSession<ShogiPracticeMatch, Exclude<ShogiGameAction, { type: "drawProposal" }>>;
  room: ShogiRoom;
  registered: boolean;
}) {
  const { match } = session;
  const selfPlayerId = match.state.players[match.humanSide];
  const playing = room.status === "playing";
  const fetchReplay = useCallback(
    async ({ signal }: { signal: AbortSignal }) => {
      const { buildShogiPracticeReplay } = await import("./shogiPracticeReplay");
      signal.throwIfAborted();
      return buildShogiPracticeReplay(match, signal);
    },
    [match],
  );
  const replay = useEventRoomReplay(room, fetchReplay);
  const [declaration, setDeclaration] = useState(false);
  const canDeclare = session.canPlay && match.state.moveNumber < 500;
  return (
    <ShogiRoomAppearance standard>
      <PracticeRoomShell
        room={room}
        session={session}
        registered={registered}
        replay={replay}
        inCheck={playing && room.checkState[room.game.turn]}
        result={room.lastRound && <ShogiResult lastRound={room.lastRound} selfId={selfPlayerId} />}
        turnActions={
          canDeclare && (
            <AppButton size="compact" appearance="secondary" onPress={() => setDeclaration(true)}>
              入玉宣言
            </AppButton>
          )
        }
        board={
          <ShogiRoomBoard
            room={room}
            selfPlayerId={selfPlayerId}
            replay={replay}
            showReadyBadge={false}
            game={displayShogiGameForRoom(room)}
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
      {declaration && canDeclare && (
        <ShogiDeclarationDialog
          canPlay={canDeclare}
          onClose={() => setDeclaration(false)}
          onDeclare={() => {
            session.handleAction({ type: "declaration" });
            setDeclaration(false);
          }}
        />
      )}
    </ShogiRoomAppearance>
  );
}
