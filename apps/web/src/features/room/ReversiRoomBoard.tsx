import type { ReversiState, Position } from "@tetraboard/reversi";
import type { ReversiRoom, RoomPresence } from "@tetraboard/protocol";
import type { BoardMotionContext } from "./boardMotion";
import type { QuarterTurn } from "./boardRotation";
import { FourReversiBoard } from "./FourReversiBoard";
import { ReversiBoardLayout } from "./ReversiBoardLayout";
import { ReversiPlayerCard } from "./ReversiPlayerCard";

type Props = {
  room: ReversiRoom;
  selfPlayerId?: string;
  viewerRotation?: QuarterTurn;
  replay?: { frame: { game: ReversiState } | null };
  presence?: Pick<RoomPresence, "hostPlayerId" | "connectedPlayerIds">;
  clockTimeMs?: number;
  showPlayerProfiles?: boolean;
  showPlayerCards?: boolean;
  showReadyBadge?: boolean;
  motion?: BoardMotionContext | null;
  game: ReversiState;
  legalMoves: Position[];
  canPlay: boolean;
  onPlaceStone: (position: Position) => void;
};

export function ReversiRoomBoard({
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
  legalMoves,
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
          <ReversiPlayerCard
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
      <FourReversiBoard
        motion={motion}
        label="リバーシの盤面"
        game={replay?.frame?.game ?? game}
        rotation={viewerRotation}
        legalMoves={legalMoves}
        canPlay={canPlay && !replay?.frame}
        onPlaceStone={onPlaceStone}
      />
    </ReversiBoardLayout>
  );
}
