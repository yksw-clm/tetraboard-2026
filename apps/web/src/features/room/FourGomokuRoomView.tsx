import { roomMatchKind } from "@tetraboard/protocol";
import { roomBoardMotion } from "./boardMotion";
import { useBoardRotation } from "./useBoardRotation";
import { FourGomokuResult } from "./FourGomokuResult";
import { useFourGomokuReplay } from "./fourGomokuReplay";
import { ReplayCard } from "./ReplayCard";
import { RoomViewShell } from "./RoomViewShell";
import type { useFourGomokuSession } from "./useFourGomokuSession";
import type { useRoomChat } from "./useRoomChat";
import { FourGomokuRoomBoard } from "./FourGomokuRoomBoard";

export function FourGomokuRoomView({
  session,
  chat,
  invited,
}: {
  session: ReturnType<typeof useFourGomokuSession>;
  chat: ReturnType<typeof useRoomChat>;
  invited: boolean;
}) {
  const { room, membership, presence } = session;
  const { rotation, rotate } = useBoardRotation();
  const displayRotation = membership ? 0 : rotation;
  const replay = useFourGomokuReplay(room.status === "waiting" ? room.lastRound : null);
  const board = (
    <FourGomokuRoomBoard
      room={room}
      selfPlayerId={membership?.playerId}
      viewerRotation={displayRotation}
      replay={replay}
      presence={presence}
      clockTimeMs={session.serverNowMs}
      showPlayerProfiles
      motion={roomBoardMotion(session, replay)}
      game={session.displayGame}
      canPlay={session.canPlay}
      onPlaceStone={session.handlePlaceStone}
    />
  );
  const inactive =
    room.status === "playing" &&
    !!session.self?.color &&
    (room.game.eliminatedColors.includes(session.self.color) ||
      room.game.completedColors.includes(session.self.color));
  return (
    <RoomViewShell
      session={session}
      chat={chat}
      invited={invited}
      board={board}
      replayCard={
        replay.frame ? (
          <ReplayCard matchKind={roomMatchKind(room)} replay={replay} theme="gomoku" />
        ) : null
      }
      result={room.lastRound ? <FourGomokuResult lastRound={room.lastRound} /> : null}
      selfEliminated={inactive}
      onRotate={rotate}
    />
  );
}
