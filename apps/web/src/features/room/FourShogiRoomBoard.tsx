import type { Side } from "@tetraboard/four-shogi";
import type { FourShogiAction } from "./shogiUiTypes";
import type { FourShogiRoom, RoomPresence } from "@tetraboard/protocol";
import { FourShogiBoardLayout, type FourShogiBoardLayoutProps } from "./FourShogiBoardLayout";
import { FourShogiPlayerCard } from "./FourShogiPlayerCard";
import { rotatedShogiViewer, type QuarterTurn } from "./boardRotation";
import type { FourShogiReplayFrame } from "./fourShogiReplayV1";
import { shogiCardPosition, shogiRoomSeats, shogiViewerSide } from "./fourShogiRoomPresentation";

type Props = Pick<
  FourShogiBoardLayoutProps<FourShogiAction>,
  | "game"
  | "highlights"
  | "eliminatedHands"
  | "pendingAction"
  | "canPlay"
  | "onAction"
  | "promotionContext"
  | "motion"
  | "formationNotice"
  | "onFormationNoticeDismiss"
> & {
  room: FourShogiRoom;
  selfPlayerId?: string;
  viewerRotation?: QuarterTurn;
  replay?: { frame: FourShogiReplayFrame | null; index: number };
  presence?: Pick<RoomPresence, "hostPlayerId" | "connectedPlayerIds">;
  clockTimeMs?: number;
  showPlayerProfiles?: boolean;
  showPlayerCards?: boolean;
  showReadyBadge?: boolean;
};

export function FourShogiRoomBoard({
  room,
  selfPlayerId,
  viewerRotation = 0,
  replay,
  presence,
  clockTimeMs,
  showPlayerProfiles = false,
  showPlayerCards = true,
  showReadyBadge = true,
  game,
  canPlay,
  eliminatedHands,
  pendingAction,
  promotionContext,
  ...boardProps
}: Props) {
  const frame = replay?.frame;
  const viewerSide = rotatedShogiViewer(shogiViewerSide(room, selfPlayerId), viewerRotation);
  const seats = shogiRoomSeats(room, selfPlayerId);
  function playerCard(side: Side) {
    const player = seats[side];
    return (
      <FourShogiPlayerCard
        key={side}
        player={player}
        side={side}
        position={shogiCardPosition(side, viewerSide)}
        room={room}
        game={frame?.game}
        self={!!player && player.id === selfPlayerId}
        host={!!player && player.id === presence?.hostPlayerId}
        connected={presence && !!player && presence.connectedPlayerIds.includes(player.id)}
        now={clockTimeMs}
        showPlayerProfile={showPlayerProfiles}
        showReadyBadge={showReadyBadge}
      />
    );
  }
  return (
    <FourShogiBoardLayout
      {...boardProps}
      compact={!showPlayerCards}
      game={frame?.game ?? game}
      eliminatedHands={frame ? frame.eliminatedHands : eliminatedHands}
      pendingAction={frame ? undefined : pendingAction}
      viewerSide={viewerSide}
      revision={`${room.roundId ?? room.lastRound?.roundId ?? "waiting"}:${room.positionRevision}:${replay?.index ?? 0}`}
      canPlay={canPlay && !frame}
      promotionContext={frame ? undefined : promotionContext}
      legalActions={room.legalActions}
      threePlayerAttackForbiddenActions={room.threePlayerAttackForbiddenActions}
      playerCards={
        showPlayerCards
          ? {
              south: playerCard("south"),
              west: playerCard("west"),
              north: playerCard("north"),
              east: playerCard("east"),
            }
          : {}
      }
      checkState={frame?.checkState ?? room.checkState}
    />
  );
}
