import { useState, type ReactNode } from "react";
import { useBlocker, useNavigate } from "react-router";
import type { Room, RoomMode } from "@tetraboard/protocol";
import { gameCapacity, gameCatalog } from "@tetraboard/protocol/games";
import { LazyResultTournamentCard } from "../tournaments/LazyResultTournamentCard";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";
import { AppDialog } from "../../shared/ui/AppDialog";
import { AppIcon } from "../../shared/ui/AppIcon";
import { BrowserSettingsButton } from "../../shared/ui/BrowserSettings";
import { appThemeClasses, gameThemes } from "../../shared/ui/appTheme";
import { CpuLevelSelector } from "../room/CpuLevelSelector";
import { ReplayCard } from "../room/ReplayCard";
import { RoomInfoCard } from "../room/RoomInfo";
import { RoomLayout } from "../room/RoomLayout";
import { RoomBoardStatusProvider } from "../room/RoomBoardGroup";
import { RoomStatusView } from "../room/RoomStatusView";
import { playerName } from "../room/roomCommonPresentation";
import { useRoomMobile } from "../room/useRoomDesktop";
import { PracticeBoardNotice } from "./PracticeBoardNotice";

type CpuLevel = 1 | 2;
type Session = {
  match: { level: CpuLevel; mode: RoomMode };
  canPlay: boolean;
  finishing: boolean;
  restoreFailed: boolean;
  storageFailed: boolean;
  cpuFailure: "retry" | "reload" | null;
  retryCpu: () => void;
  handleResignClick: () => void;
  leave: () => void;
  start: (level: CpuLevel, mode: RoomMode, entry: "rematch" | "restart") => void;
};
type Replay = Pick<Parameters<typeof ReplayCard>[0]["replay"], "frames" | "index" | "select"> & {
  loading?: boolean;
  error?: string | null;
  retry?: () => void;
};

export function PracticeRoomShell({
  room,
  session,
  board,
  result,
  replay,
  registered,
  inCheck,
  turnActions,
  tutorial,
}: {
  room: Room;
  session: Session;
  board: ReactNode;
  result: ReactNode;
  replay: Replay;
  registered: boolean;
  inCheck?: boolean;
  turnActions?: ReactNode;
  tutorial?: { board: ReactNode; panel: ReactNode };
}) {
  const game = room.settings.game;
  const { lobbyPath, hasModes } = gameCatalog[game];
  const theme = gameThemes[game];
  const desktop = !useRoomMobile();
  const [tab, setTab] = useState("board");
  const [replayOpen, setReplayOpen] = useState(false);
  const [dialog, setDialog] = useState<"resign" | "restart" | null>(null);
  const [resultDismissed, setResultDismissed] = useState(false);
  const { match, canPlay, finishing } = session;
  const [nextLevel, setNextLevel] = useState(match.level);
  const [nextMode, setNextMode] = useState(match.mode);
  const playing = room.status === "playing";
  const turn = playing
    ? room.players.find(
        (player) => ("side" in player ? player.side : player.color) === room.game.turn,
      )
    : undefined;
  const navigate = useNavigate();
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      playing && currentLocation.pathname !== nextLocation.pathname,
  );
  const requestedDialog = blocker.state === "blocked" ? "leave" : dialog;
  const showResult = !tutorial && !requestedDialog && Boolean(result) && !resultDismissed;

  function closeDialog() {
    if (blocker.state === "blocked") blocker.reset();
    setNextLevel(match.level);
    setNextMode(match.mode);
    setDialog(null);
  }

  function confirmDialog() {
    setDialog(null);
    if (requestedDialog === "restart") session.start(nextLevel, nextMode, "restart");
    if (requestedDialog === "resign") session.handleResignClick();
    if (blocker.state === "blocked") {
      session.leave();
      blocker.proceed();
    }
  }

  const options = (
    <div className="grid gap-2">
      {hasModes && (
        <div
          className="flex rounded-lg bg-surface-muted p-0.5"
          role="group"
          aria-label="次の対局のモード"
        >
          {(["singles", "doubles"] as const).map((mode) => (
            <AppButton
              key={mode}
              size="compact"
              appearance="quiet"
              aria-pressed={nextMode === mode}
              className="flex-1 aria-pressed:bg-white aria-pressed:text-brand"
              onPress={() => setNextMode(mode)}
            >
              {mode === "singles" ? "シングルス" : "ダブルス"}
            </AppButton>
          ))}
        </div>
      )}
      <CpuLevelSelector
        label="次の対局のCPUレベル"
        level={nextLevel}
        disabled={false}
        onChange={setNextLevel}
      />
    </div>
  );
  const replayCard = replay.error ? (
    <div className="flex items-center gap-2 text-xs" role="alert">
      {replay.error}
      <AppButton size="compact" onPress={replay.retry}>
        再試行
      </AppButton>
    </div>
  ) : replay.loading ? (
    <p className="text-xs text-muted" role="status">
      棋譜を読み込んでいます…
    </p>
  ) : replay.frames.length > 0 ? (
    <ReplayCard replay={replay} theme={theme} placement={desktop ? "footer" : "status"} />
  ) : null;
  const status = (
    <RoomStatusView
      turn={!finishing && turn ? { name: playerName(turn), self: canPlay, inCheck } : undefined}
      message={playing ? undefined : "終局"}
      beforeReplay={
        result && (
          <AppButton
            size="compact"
            appearance="secondary"
            onPress={() => setResultDismissed(false)}
          >
            対局結果
          </AppButton>
        )
      }
      replay={desktop ? undefined : replayCard}
      replayPanel={
        replayCard ? { open: replayOpen, onToggle: () => setReplayOpen(!replayOpen) } : undefined
      }
    >
      {playing && !finishing && (
        <>
          {turnActions}
          <AppButton
            size="compact"
            appearance="danger"
            isDisabled={!canPlay}
            onPress={() => setDialog("resign")}
          >
            投了
          </AppButton>
          <AppButton
            size="compact"
            appearance="secondary"
            onPress={() => {
              setNextLevel(match.level);
              setNextMode(match.mode);
              setDialog("restart");
            }}
          >
            やり直す
          </AppButton>
        </>
      )}
    </RoomStatusView>
  );

  return (
    <main
      className={`app-theme ${appThemeClasses[theme]} room-background relative flex flex-col h-dvh overflow-hidden text-ink text-sm leading-normal`}
    >
      {(session.restoreFailed || session.storageFailed) && (
        <div className="shrink-0 bg-surface px-2 py-1 text-center text-xs" role="status">
          {session.restoreFailed && <p>前の対局を続けられなかったため、新しい対局を始めました。</p>}
          {session.storageFailed && <p>このブラウザでは、再読み込みすると対局を続けられません。</p>}
        </div>
      )}
      <RoomLayout
        desktop={desktop}
        tab={tab}
        onTabChange={setTab}
        board={
          tutorial && !desktop ? (
            <RoomBoardStatusProvider status={tutorial.panel}>
              {tutorial.board}
            </RoomBoardStatusProvider>
          ) : (
            (tutorial?.board ?? board)
          )
        }
        statusBelowBoard
        status={tutorial ? (desktop ? tutorial.panel : null) : status}
        boardOverlay={tutorial ? undefined : <PracticeBoardNotice session={session} />}
        myTurn={!tutorial && canPlay}
        showChatTab={false}
        chat={
          <AppCard density="compact" className="flex h-full flex-col">
            <h2 className="text-base font-bold">チャット</h2>
            <p className="text-xs text-muted">練習対局ではチャットを使えません。</p>
          </AppCard>
        }
        info={
          <RoomInfoCard
            heading="練習対局"
            settings={room.settings}
            localCpuLevel={match.level}
            settingsAction={
              <BrowserSettingsButton
                compact
                theme={theme}
                appearanceScope="none"
                showStampSetting={false}
                disabled={finishing}
              />
            }
          >
            <p className="text-xs text-muted">この対局は記録されません。</p>
            <AppButton
              size="compact"
              className="w-full"
              appearance="danger"
              onPress={() => {
                if (!playing) session.leave();
                void navigate(lobbyPath);
              }}
            >
              <AppIcon name="leave" />
              退室
            </AppButton>
          </RoomInfoCard>
        }
        replay={desktop && !tutorial ? replayCard : null}
      />
      {requestedDialog && (
        <AppDialog
          title={
            requestedDialog === "leave"
              ? "退室しますか？"
              : requestedDialog === "resign"
                ? "投了しますか？"
                : "やり直しますか？"
          }
          theme={theme}
          size="compact"
          onClose={closeDialog}
        >
          <p>
            {requestedDialog === "leave"
              ? "退室すると、この対局は終了します。"
              : requestedDialog === "resign"
                ? "投了すると負けになります。"
                : "この対局を終了し、新しい対局を始めます。"}
          </p>
          {requestedDialog === "restart" && options}
          <div className="mt-4 flex justify-end gap-2">
            <AppButton size="compact" onPress={closeDialog}>
              キャンセル
            </AppButton>
            <AppButton
              size="compact"
              appearance="danger"
              onPress={confirmDialog}
              isDisabled={requestedDialog === "resign" && !canPlay}
            >
              {requestedDialog === "leave"
                ? "退室する"
                : requestedDialog === "resign"
                  ? "投了する"
                  : "やり直す"}
            </AppButton>
          </div>
        </AppDialog>
      )}
      {showResult && (
        <AppDialog
          title="対局結果"
          theme={theme}
          size="compact"
          onClose={() => setResultDismissed(true)}
        >
          {result}
          <p className="my-2 text-xs text-muted">
            この対局は記録されていません。ログインしてオンラインで対局すると、戦績とレートが残ります。
            {!registered && (
              <AppButtonLink to="/login" size="compact" appearance="quiet">
                ログイン
              </AppButtonLink>
            )}
          </p>
          <div className="grid gap-2">
            {options}
            <AppButton
              size="compact"
              appearance="primary"
              className="w-full"
              onPress={() => session.start(nextLevel, nextMode, "rematch")}
            >
              もう一局
            </AppButton>
            {gameCapacity(game) === 4 && (
              <LazyResultTournamentCard game={game} placement="practice_result" />
            )}
            <AppButtonLink to={lobbyPath} state={{ roomEntryIntent: "create" }} size="compact">
              友達とルームを作る
            </AppButtonLink>
            <AppButtonLink to={lobbyPath} size="compact" appearance="quiet">
              ロビーへ
            </AppButtonLink>
          </div>
        </AppDialog>
      )}
    </main>
  );
}
