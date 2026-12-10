import type { FourGomokuState, Position } from "@tetraboard/four-gomoku";
import type { FourGomokuRoom, RoomPresence } from "@tetraboard/protocol";
import type { BoardMotionContext } from "./boardMotion";
import { rotatedSeatIndex, type QuarterTurn } from "./boardRotation";
import { seatPositions } from "./roomCommonPresentation";
import { fourGomokuRoomSeats } from "./fourGomokuPresentation";
import { GomokuBoard } from "./GomokuBoard";
import { RoomBoardLayout } from "./RoomLayout";
import { FourGomokuPlayerCard } from "./FourGomokuPlayerCard";

type Props = {
  room: FourGomokuRoom;
  selfPlayerId?: string;
  viewerRotation?: QuarterTurn;
  replay?: { frame: { game: FourGomokuState } | null };
  presence?: Pick<RoomPresence, "hostPlayerId" | "connectedPlayerIds">;
  clockTimeMs?: number;
  showPlayerProfiles?: boolean;
  showPlayerCards?: boolean;
  showReadyBadge?: boolean;
  motion?: BoardMotionContext | null;
  game: FourGomokuState;
  canPlay: boolean;
  onPlaceStone: (position: Position) => void;
};

export function FourGomokuRoomBoard({
  room,
  selfPlayerId,
  viewerRotation = 0,
  replay,
  presence,
  clockTimeMs,
  showPlayerProfiles = false,
  showPlayerCards = true,
  showReadyBadge = true,
  motion,
  game,
  canPlay,
  onPlaceStone,
}: Props) {
  return (
    <RoomBoardLayout showPlayerCards={showPlayerCards} hasNotice={false}>
      {showPlayerCards &&
        fourGomokuRoomSeats(room, selfPlayerId).map((p, i) => (
          <FourGomokuPlayerCard
            key={p?.id ?? i}
            player={p}
            position={seatPositions[rotatedSeatIndex(i, viewerRotation)]}
            self={!!p && p.id === selfPlayerId}
            host={!!p && p.id === presence?.hostPlayerId}
            connected={p && presence ? presence.connectedPlayerIds.includes(p.id) : undefined}
            room={room}
            now={clockTimeMs}
            showPlayerProfile={showPlayerProfiles}
            showReadyBadge={showReadyBadge}
          />
        ))}
      <GomokuBoard
        motion={motion}
        label="四人五目並べの盤面"
        fitBoardSize={!showPlayerCards}
        game={replay?.frame?.game ?? game}
        rotation={viewerRotation}
        canPlay={canPlay && !replay?.frame}
        onPlaceStone={onPlaceStone}
      />
    </RoomBoardLayout>
  );
}
