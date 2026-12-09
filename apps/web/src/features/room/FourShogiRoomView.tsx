import { ShogiRoomAppearance } from "./ShogiRoomAppearance";
import { roomMatchKind } from "@tetraboard/protocol";
import { roomBoardMotion } from "./boardMotion";
import { useBoardRotation } from "./useBoardRotation";
import { AppButton } from "../../shared/ui/AppButton";
import { FourShogiRoomBoard } from "./FourShogiRoomBoard";
import { FourShogiGameResultView } from "./FourShogiGameResultView";
import { ReplayCard } from "./ReplayCard";
import { RoomViewShell } from "./RoomViewShell";
import { useFourShogiRoomReplay } from "./useFourShogiRoomReplay";
import { useShogiFormationNotice } from "./useShogiFormationNotice";
import type { useFourShogiRoomSession } from "./useFourShogiRoomSession";
import type { useRoomChat } from "./useRoomChat";

export function FourShogiRoomView({
  session,
  chat,
  invited,
}: {
  session: ReturnType<typeof useFourShogiRoomSession>;
  chat: ReturnType<typeof useRoomChat>;
  invited: boolean;
}) {
  const { room, membership, presence } = session;
  const { rotation, rotate } = useBoardRotation();
  const viewerRotation = membership === null ? rotation : 0;
  const replay = useFourShogiRoomReplay(room);
  const formation = useShogiFormationNotice(
    room,
    membership?.playerId,
    session.authenticated &&
      session.connection === "接続済み" &&
      !session.leaving &&
      session.unavailable === null &&
      replay.frame === null,
  );
  const selfIsEliminated =
    room.status === "playing" &&
    room.game.eliminations.some((entry) => entry.side === session.self?.side);
  const promotionUnavailable =
    session.unavailable !== null || (!session.authenticated && session.socketError !== null);
  const board = (
    <>
      <FourShogiRoomBoard
        room={room}
        selfPlayerId={membership?.playerId}
        viewerRotation={viewerRotation}
        presence={presence}
        clockTimeMs={session.serverNowMs}
        showPlayerProfiles
        replay={replay}
        motion={roomBoardMotion(session, replay)}
        formationNotice={formation.notice?.name}
        onFormationNoticeDismiss={formation.dismiss}
        game={session.displayGame}
        eliminatedHands={session.eliminatedHands?.hands}
        pendingAction={session.pendingMove?.action}
        canPlay={session.canPlay}
        promotionContext={
          room.status === "playing" &&
          session.self?.side &&
          !selfIsEliminated &&
          !promotionUnavailable
            ? {
                instanceId: room.instanceId,
                playerId: session.self.id,
                roundId: room.roundId,
                positionRevision: room.positionRevision,
                side: session.self.side,
                confirmed: session.authenticated && session.connection === "接続済み",
              }
            : undefined
        }
        onAction={session.handleShogiAction}
      />
      {(replay.loading || replay.error) && (
        <div
          className="absolute bottom-1 inset-x-1 flex items-center justify-center gap-2 rounded-lg bg-white/95 px-2 py-1 text-xs"
          role={replay.error ? "alert" : "status"}
        >
          <span>{replay.error ?? "棋譜を読み込んでいます…"}</span>
          {replay.error && (
            <AppButton
              size="compact"
              appearance="secondary"
              isDisabled={replay.loading}
              isPending={replay.retrying}
              onPress={replay.retry}
            >
              再試行
            </AppButton>
          )}
        </div>
      )}
    </>
  );
  const view = (
    <RoomViewShell
      session={session}
      operationNotice={session.moveNotice}
      turnActions={
        room.tournamentId === undefined &&
        room.status === "playing" &&
        session.self !== undefined &&
        room.players.find((player) => player.side === room.game.turn)?.id === session.self?.id && (
          <AppButton
            size="compact"
            appearance="secondary"
            isDisabled={!session.canPlay}
            isPending={session.pendingGameAction?.type === "draw"}
            onPress={session.handleDrawProposalClick}
          >
            {room.game.drawProposals.includes(room.game.turn) ? "引分取消" : "引分提案"}
          </AppButton>
        )
      }

      onRotate={rotate}
      chat={chat}
      invited={invited}
      board={board}
      replayCard={
        replay.frame ? (
          <ReplayCard matchKind={roomMatchKind(room)} replay={replay} theme="four-shogi" />
        ) : null
      }
      result={(rating) =>
        room.lastRound && (
          <FourShogiGameResultView
            lastRound={room.lastRound}
            currentPlayers={room.players}
            rating={rating && "players" in rating ? rating : undefined}
            ownPlayerId={session.membership?.playerId}
            replay={replay}
          />
        )
      }
      selfEliminated={
        room.status === "playing" &&
        !!session.self?.side &&
        room.game.eliminations.some((entry) => entry.side === session.self?.side)
      }
    />
  );
  return <ShogiRoomAppearance>{view}</ShogiRoomAppearance>;
}
