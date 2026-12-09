import { otherSide, sides, type ShogiAction, type Side } from "@tetraboard/shogi";
import type { RoomPresence, ShogiRoom } from "@tetraboard/protocol";
import type { ReactNode } from "react";
import { FourShogiBoardLayout, type FourShogiBoardLayoutProps } from "./FourShogiBoardLayout";
import { ShogiPlayerCard } from "./ShogiPlayerCard";
import type { QuarterTurn } from "./boardRotation";
import { shogiRoomSeats, shogiViewerSide } from "./standardShogiRoomPresentation";
import type { ShogiReplayFrame } from "./standardShogiReplayV1";

type Props = Pick<
  FourShogiBoardLayoutProps<ShogiAction>,
  "game" | "pendingAction" | "canPlay" | "onAction" | "promotionContext" | "motion"
> & {
  room: ShogiRoom;
  selfPlayerId?: string;
  viewerRotation?: QuarterTurn;
  replay?: { frame: ShogiReplayFrame | null; index: number };
  presence?: Pick<RoomPresence, "hostPlayerId" | "connectedPlayerIds">;
  clockTimeMs?: number;
  showPlayerProfiles?: boolean;
  showPlayerCards?: boolean;
  showReadyBadge?: boolean;
};

export function ShogiRoomBoard({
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
  pendingAction,
  canPlay,
  promotionContext,
  ...boardProps
}: Props) {
  const frame = replay?.frame;
  const baseSide = shogiViewerSide(room, selfPlayerId);
  const viewerSide = viewerRotation % 2 ? otherSide(baseSide) : baseSide;
  const seats = shogiRoomSeats(room, selfPlayerId);
  const playerCards = Object.fromEntries(
    sides.map((side) => {
      const player = seats[side];
      return [
        side,
        <ShogiPlayerCard
          key={side}
          player={player}
          side={side}
          position={side === viewerSide ? "bottom" : "top"}
          room={room}
          game={frame?.game}
          self={!!player && player.id === selfPlayerId}
          host={!!player && player.id === presence?.hostPlayerId}
          connected={presence && !!player && presence.connectedPlayerIds.includes(player.id)}
          now={clockTimeMs}
          showPlayerProfile={showPlayerProfiles}
          showReadyBadge={showReadyBadge}
        />,
      ];
    }),
  ) as Record<Side, ReactNode>;
  return (
    <FourShogiBoardLayout
      {...boardProps}
      compact={!showPlayerCards}
      standard
      game={frame?.game ?? game}
      pendingAction={frame ? undefined : pendingAction}
      viewerSide={viewerSide}
      revision={`${room.roundId ?? room.lastRound?.roundId ?? "waiting"}:${room.positionRevision}:${replay?.index ?? 0}`}
      canPlay={canPlay && !frame}
      promotionContext={frame ? undefined : promotionContext}
      legalActions={room.legalActions}
      playerCards={showPlayerCards ? playerCards : {}}
      checkState={frame?.checkState ?? room.checkState}
    />
  );
}
