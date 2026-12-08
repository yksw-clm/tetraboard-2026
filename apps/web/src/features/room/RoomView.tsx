import { roomMatchKind } from "@tetraboard/protocol";
import { roomBoardMotion } from "./boardMotion";
import { useBoardRotation } from "./useBoardRotation";
import { GameResultView } from "./GameResultView";
import { ReplayCard } from "./ReplayCard";
import { RoomViewShell } from "./RoomViewShell";
import { useRoomReplay } from "./useRoomReplay";
import { type useRoomChat } from "./useRoomChat";
import { type useRoomSession } from "./useRoomSession";
import { FourReversiRoomBoard } from "./FourReversiRoomBoard";

export function RoomView({
  session,
  chat,
  invited,
}: {
  session: ReturnType<typeof useRoomSession>;
  chat: ReturnType<typeof useRoomChat>;
  invited: boolean;
}) {
  const { room, membership, presence } = session;
  const { rotation, rotate } = useBoardRotation();
  const viewerRotation = membership === null ? rotation : 0;
  const replay = useRoomReplay(room);
  const replayCard = replay.frame ? (
    <ReplayCard matchKind={roomMatchKind(room)} replay={replay} />
  ) : null;
  const board = (
    <FourReversiRoomBoard
      room={room}
      selfPlayerId={membership?.playerId}
      viewerRotation={viewerRotation}
      replay={replay}
      presence={presence}
      clockTimeMs={session.serverNowMs}
      showPlayerProfiles
      motion={roomBoardMotion(session, replay)}
      game={session.displayGame}
      legalMoves={session.legalMoves}
      canPlay={session.canPlay}
      onPlaceStone={session.handlePlaceStone}
    />
  );
  return (
    <RoomViewShell
      session={session}
      onRotate={rotate}
      chat={chat}
      invited={invited}
      board={board}
      replayCard={replayCard}
      result={(rating) =>
        room.lastRound && (
          <GameResultView
            lastRound={room.lastRound}
            currentPlayers={room.players}
            rating={rating && "players" in rating ? rating : undefined}
            ownPlayerId={membership?.playerId}
          />
        )
      }
      selfEliminated={
        room.status === "playing" &&
        !!session.self?.color &&
        room.game.eliminatedColors.includes(session.self.color)
      }
    />
  );
}
