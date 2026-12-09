import { roomMatchKind } from "@tetraboard/protocol";
import { roomBoardMotion } from "./boardMotion";
import { AppToastRegion } from "../../shared/ui/AppToastRegion";
import { useState } from "react";
import type { QuarterTurn } from "./boardRotation";
import { GomokuResult } from "./GomokuResult";
import { useGomokuReplay } from "./gomokuReplay";
import { ReplayCard } from "./ReplayCard";
import { RoomViewShell } from "./RoomViewShell";
import type { useGomokuSession } from "./useGomokuSession";
import type { useRoomChat } from "./useRoomChat";
import { GomokuRoomBoard } from "./GomokuRoomBoard";

export function GomokuRoomView({
  session,
  chat,
  invited,
}: {
  session: ReturnType<typeof useGomokuSession>;
  chat: ReturnType<typeof useRoomChat>;
  invited: boolean;
}) {
  const { room, membership, presence } = session;
  const [rotation, setRotation] = useState<QuarterTurn>(0);
  const displayRotation = membership ? 0 : rotation;
  const replay = useGomokuReplay(room.status === "waiting" ? room.lastRound : null);
  const board = (
    <GomokuRoomBoard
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
  return (
    <RoomViewShell
      session={session}
      chat={chat}
      invited={invited}
      board={
        <>
          {board}
          {!session.toast.shared && <AppToastRegion queue={session.toast.queue} theme="gomoku" />}
        </>
      }
      replayCard={
        replay.frame ? (
          <ReplayCard matchKind={roomMatchKind(room)} replay={replay} theme="gomoku" />
        ) : null
      }
      result={room.lastRound ? <GomokuResult lastRound={room.lastRound} /> : null}
      selfEliminated={false}
      onRotate={() => setRotation((r) => (r === 0 ? 2 : 0))}
      operationNotice={`禁手ルール：${(replay.frame?.game.forbiddenRules ?? room.settings.forbiddenRules) ? "ON" : "OFF"}`}
    />
  );
}
