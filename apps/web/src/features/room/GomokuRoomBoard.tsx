import type { GomokuState, Position } from "@tetraboard/gomoku";
import type { GomokuRoom, RoomPresence } from "@tetraboard/protocol";
import type { BoardMotionContext } from "./boardMotion";
import type { QuarterTurn } from "./boardRotation";
import { GomokuBoard } from "./GomokuBoard";
import { ReversiBoardLayout } from "./ReversiBoardLayout";
import { GomokuPlayerCard } from "./GomokuPlayerCard";

type Props = {
  room: GomokuRoom;
  selfPlayerId?: string;
  viewerRotation?: QuarterTurn;
  replay?: { frame: { game: GomokuState } | null };
  presence?: Pick<RoomPresence, "hostPlayerId" | "connectedPlayerIds">;
  clockTimeMs?: number;
  showPlayerProfiles?: boolean;
  showPlayerCards?: boolean;
  showReadyBadge?: boolean;
  motion?: BoardMotionContext | null;
  game: GomokuState;
  canPlay: boolean;
  onPlaceStone: (position: Position) => void;
};

export function GomokuRoomBoard({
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
  const anchor =
    room.players.find((p) => p.id === selfPlayerId) ??
    (room.status === "playing" ? room.players.find((p) => p.color === "black") : room.players[0]);
  const seats = [anchor ?? null, room.players.find((p) => p.id !== anchor?.id) ?? null];
  return (
    <ReversiBoardLayout showPlayerCards={showPlayerCards}>
      {showPlayerCards &&
        seats.map((p, i) => (
          <GomokuPlayerCard
            key={p?.id ?? i}
            player={p}
            position={(i === 0) === (viewerRotation === 0) ? "bottom" : "top"}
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
        label="五目並べの盤面"
        game={replay?.frame?.game ?? game}
        rotation={viewerRotation}
        canPlay={canPlay && !replay?.frame}
        onPlaceStone={onPlaceStone}
      />
    </ReversiBoardLayout>
  );
}
