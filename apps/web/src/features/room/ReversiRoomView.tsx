import { roomMatchKind } from "@tetraboard/protocol";
import { roomBoardMotion } from "./boardMotion";
import { useState } from "react";
import type { QuarterTurn } from "./boardRotation";
import { ReversiResult } from "./ReversiResult";
import { useReversiReplay } from "./reversiReplay";
import { ReplayCard } from "./ReplayCard";
import { RoomViewShell } from "./RoomViewShell";
import type { useReversiSession } from "./useReversiSession";
import type { useRoomChat } from "./useRoomChat";
import { ReversiRoomBoard } from "./ReversiRoomBoard";

export function ReversiRoomView({
  session,
  chat,
  invited,
}: {
  session: ReturnType<typeof useReversiSession>;
  chat: ReturnType<typeof useRoomChat>;
  invited: boolean;
}) {
  const { room, membership, presence } = session;
  const [rotation, setRotation] = useState<QuarterTurn>(0);
  const displayRotation = membership ? 0 : rotation;
  const replay = useReversiReplay(room.status === "waiting" ? room.lastRound : null);
  const board = (
    <ReversiRoomBoard
      room={room}
      selfPlayerId={membership?.playerId}
      viewerRotation={displayRotation}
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
      chat={chat}
      invited={invited}
      board={board}
      replayCard={
        replay.frame ? (
          <ReplayCard matchKind={roomMatchKind(room)} replay={replay} theme="reversi" />
        ) : null
      }
      result={(rating) =>
        room.lastRound ? (
          <ReversiResult
            lastRound={room.lastRound}
            selfId={membership?.playerId}
            ratingResult={rating && !("players" in rating) ? rating : undefined}
          />
        ) : null
      }
      selfEliminated={false}
      onRotate={() => setRotation((r) => (r === 0 ? 2 : 0))}
      operationNotice={
        room.status === "playing" && room.game.consecutivePasses.length
          ? `自動パス：${room.game.consecutivePasses.map((c) => (c === "black" ? "黒" : "白")).join(" → ")}`
          : null
      }
    />
  );
}
