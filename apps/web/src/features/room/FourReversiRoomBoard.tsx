import type { FourReversiState, Position } from "@tetraboard/four-reversi";
import type { FourReversiRoom, RoomPresence } from "@tetraboard/protocol";
import type { BoardMotionContext } from "./boardMotion";
import { rotatedSeatIndex, type QuarterTurn } from "./boardRotation";
import { FourReversiBoard } from "./FourReversiBoard";
import { RoomBoardLayout } from "./RoomLayout";
import { PlayerCard } from "./PlayerCard";
import { colorNames, fourReversiRoomSeats, seatPositions } from "./roomPresentation";

type Props = {
  room: FourReversiRoom;
  selfPlayerId?: string;
  viewerRotation?: QuarterTurn;
  replay?: { frame: { game: FourReversiState } | null };
  presence?: Pick<RoomPresence, "hostPlayerId" | "connectedPlayerIds">;
  clockTimeMs?: number;
  showPlayerProfiles?: boolean;
  showPlayerCards?: boolean;
  showReadyBadge?: boolean;
  motion?: BoardMotionContext | null;
  game: FourReversiState;
  legalMoves: Position[];
  canPlay: boolean;
  onPlaceStone: (position: Position) => void;
};

export function FourReversiRoomBoard({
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
  const hasPassNotice = room.status === "playing" && room.game.consecutivePasses.length > 0;
  return (
    <RoomBoardLayout showPlayerCards={showPlayerCards} hasNotice={hasPassNotice}>
      {showPlayerCards &&
        fourReversiRoomSeats(room, selfPlayerId).map((player, index) => (
          <PlayerCard
            key={player?.id ?? seatPositions[index]}
            position={seatPositions[rotatedSeatIndex(index, viewerRotation)]}
            player={player}
            room={room}
            self={!!player && player.id === selfPlayerId}
            host={!!player && player.id === presence?.hostPlayerId}
            connected={presence && !!player && presence.connectedPlayerIds.includes(player.id)}
            now={clockTimeMs}
            showPlayerProfile={showPlayerProfiles}
            showReadyBadge={showReadyBadge}
          />
        ))}
      <FourReversiBoard
        motion={motion}
        rotation={viewerRotation}
        game={replay?.frame?.game ?? game}
        legalMoves={legalMoves}
        canPlay={canPlay && !replay?.frame}
        onPlaceStone={onPlaceStone}
      />
      {hasPassNotice && (
        <p
          className="absolute bottom-0 w-full group-data-[with-status=true]/board-layout:static group-data-[with-status=true]/board-layout:col-span-full group-data-[with-status=true]/board-layout:row-start-4 text-center text-[11px] text-[#536d5c] pointer-events-none [@media(max-width:767px)]:static [@media(max-width:767px)]:col-span-full [@media(max-width:767px)]:text-[10px]"
          role="status"
        >
          自動パス：{room.game.consecutivePasses.map((color) => colorNames[color]).join(" → ")}
        </p>
      )}
    </RoomBoardLayout>
  );
}
