import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { AppButton } from "../../shared/ui/AppButton";
import { sendFunnelEvent } from "../../shared/funnelEvents";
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
  const [tutorial, setTutorial] = useState<{
    source: "auto" | "button";
    component: ComponentType<{
      source: "auto" | "button";
      onExit: () => void;
      children: (content: { board: ReactNode; panel: ReactNode }) => ReactNode;
    }>;
  } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const autoStarted = useRef(false);
  const [auto] = useState(() => {
    try {
      return localStorage.getItem("tetraboard:four-shogi-tutorial:seen") === null;
    } catch {
      return false;
    }
  });
  const begin = useCallback((source: "auto" | "button") => {
    setLoadFailed(false);
    void import("./FourShogiTutorialView")
      .then(({ default: component }) => {
        if (source === "auto") {
          try {
            localStorage.setItem("tetraboard:four-shogi-tutorial:seen", "1");
          } catch {
            /* 操作は続けられます。 */
          }
        }
        sendFunnelEvent({ name: "tutorial_started", game: "four-shogi", source });
        setTutorial({ source, component });
      })
      .catch(() => setLoadFailed(true));
  }, []);
  useEffect(() => {
    if (auto && !autoStarted.current) {
      autoStarted.current = true;
      begin("auto");
    }
  }, [auto, begin]);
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
    <PracticeRound
      key={session.match.id}
      session={session}
      room={room}
      registered={registered}
      onTutorial={() => begin("button")}
      loadFailed={loadFailed}
      tutorial={tutorial}
      onExitTutorial={() => setTutorial(null)}
    />
  );
}

function PracticeRound({
  session,
  room,
  registered,
  onTutorial,
  loadFailed,
  tutorial,
  onExitTutorial,
}: {
  session: PracticeSession<PracticeMatch, FourShogiAction>;
  room: FourShogiRoom;
  registered: boolean;
  onTutorial: () => void;
  loadFailed: boolean;
  tutorial: {
    source: "auto" | "button";
    component: ComponentType<{
      source: "auto" | "button";
      onExit: () => void;
      children: (content: { board: ReactNode; panel: ReactNode }) => ReactNode;
    }>;
  } | null;
  onExitTutorial: () => void;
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
  const shell = (content?: { board: ReactNode; panel: ReactNode }) => (
    <PracticeRoomShell
      tutorial={content}
      room={room}
      turnActions={
        <>
          <AppButton size="compact" appearance="secondary" onPress={onTutorial}>
            遊び方
          </AppButton>
          {loadFailed && (
            <span role="alert">遊び方を読み込めませんでした。再読み込みしてお試しください。</span>
          )}
        </>
      }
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
  );
  const Tutorial = tutorial?.component;
  return (
    <ShogiRoomAppearance>
      {Tutorial && tutorial ? (
        <Tutorial source={tutorial.source} onExit={onExitTutorial}>
          {shell}
        </Tutorial>
      ) : (
        shell()
      )}
    </ShogiRoomAppearance>
  );
}
