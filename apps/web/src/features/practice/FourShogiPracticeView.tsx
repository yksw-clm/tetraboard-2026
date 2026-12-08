import { avatarPresetUrl, type FourShogiRoom } from "@tetraboard/protocol";
import { gameCatalog } from "@tetraboard/protocol/games";
import { useCallback, useMemo, useState } from "react";
import { useBlocker, useNavigate } from "react-router";
import { preloadRecovery } from "../../shared/preloadRecovery";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppDialog } from "../../shared/ui/AppDialog";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { BrowserSettingsButton } from "../../shared/ui/BrowserSettings";
import { appThemeClasses } from "../../shared/ui/appTheme";
import { useAccount } from "../account/useAccount";
import { CpuLevelSelector } from "../room/CpuLevelSelector";
import { FourShogiGameResultView } from "../room/FourShogiGameResultView";
import { FourShogiRoomBoard } from "../room/FourShogiRoomBoard";
import { ReplayCard } from "../room/ReplayCard";
import { RoomBoardOnlyLayout } from "../room/RoomLayout";
import { RoomStatusCard } from "../room/RoomStatusCard";
import { ShogiRoomAppearance } from "../room/ShogiRoomAppearance";
import { displayShogiGameForRoom } from "../room/fourShogiRoomPresentation";
import { playerName } from "../room/roomCommonPresentation";
import { useEventRoomReplay } from "../room/useEventRoomReplay";
import { clearPracticeMatch } from "./fourShogiPracticeStorage";
import { fourShogiPractice } from "./fourShogiPracticeGame";
import { useFourShogiPractice } from "./useFourShogiPractice";

const theme = "four-shogi";
const lobbyPath = gameCatalog[theme].lobbyPath;
const { toRoomView } = fourShogiPractice;
type Session = NonNullable<ReturnType<typeof useFourShogiPractice>>;
type Dialog = "resign" | "restart" | "leave" | "settings" | null;

export default function FourShogiPracticeView({
  resume,
  entry = "direct",
}: {
  resume: boolean;
  entry?: "direct" | "top_button";
}) {
  const session = useFourShogiPractice({ resume, entry });
  const { user } = useAccount();
  const profile = user && !user.isGuest ? user : null;
  const match = session?.match;
  const name = profile?.name;
  const avatarUrl =
    profile?.avatarUrl ??
    (profile?.avatarPresetId ? avatarPresetUrl(profile.avatarPresetId) : null);
  const room = useMemo(
    () => match && toRoomView(match, name === undefined ? undefined : { name, avatarUrl }),
    [match, name, avatarUrl],
  );
  if (!session || !room)
    return <AppPageLoading theme={theme} message="練習対局を復元しています…" />;
  return (
    <PracticeRound
      key={session.match.id}
      session={session}
      room={room}
      registered={profile !== null}
    />
  );
}

function PracticeRound({
  session,
  room,
  registered,
}: {
  session: Session;
  room: FourShogiRoom;
  registered: boolean;
}) {
  const { match, canPlay } = session;
  const playing = room.status === "playing";
  const navigate = useNavigate();
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      playing && currentLocation.pathname !== nextLocation.pathname,
  );
  const [dialog, setDialog] = useState<Dialog>(null);
  const [resultDismissed, setResultDismissed] = useState(false);
  const [nextLevel, setNextLevel] = useState(match.level);
  const requestedDialog = blocker.state === "blocked" ? "leave" : dialog;
  const showResults = !requestedDialog && room.lastRound !== null && !resultDismissed;
  const turn = playing ? room.players.find(({ side }) => side === room.game.turn) : undefined;
  const selfPlayerId = match.state.players[match.humanSide];
  const checked = playing && room.checkState[room.game.turn];
  const fetchReplay = useCallback(
    async ({ signal }: { signal: AbortSignal }) => {
      const { buildPracticeReplay } = await import("./fourShogiPracticeReplay");
      signal.throwIfAborted();
      return buildPracticeReplay(match, signal);
    },
    [match],
  );
  const replay = useEventRoomReplay(room, fetchReplay);

  function closeDialog() {
    if (blocker.state === "blocked") blocker.reset();
    setDialog(null);
  }

  function confirmDialog() {
    setDialog(null);
    if (requestedDialog === "restart") session.start(nextLevel, "restart");
    if (requestedDialog === "resign") session.handleResignClick();
    if (requestedDialog === "leave") {
      session.leave();
      clearPracticeMatch();
      if (blocker.state === "blocked") blocker.proceed();
      else void navigate("/");
    }
  }

  const levelSelector = (
    <CpuLevelSelector
      label="次の対局のCPUレベル"
      level={nextLevel}
      disabled={false}
      onChange={setNextLevel}
    />
  );
  const showMotion = replay.frame === null || replay.index === replay.frames.length - 1;
  const board = (
    <ShogiRoomAppearance showPlaceholder={false}>
      <FourShogiRoomBoard
        room={room}
        showReadyBadge={false}
        selfPlayerId={selfPlayerId}
        replay={replay}
        motion={showMotion ? { scope: match.id, moveNumber: match.state.moveNumber } : null}
        game={displayShogiGameForRoom(room)}
        eliminatedHands={match.eliminatedHands}
        canPlay={canPlay}
        promotionContext={
          playing
            ? {
                instanceId: room.instanceId,
                playerId: selfPlayerId,
                roundId: room.roundId,
                positionRevision: room.positionRevision,
                side: match.humanSide,
                confirmed: true,
              }
            : undefined
        }
        onAction={session.handleShogiAction}
      />
    </ShogiRoomAppearance>
  );
  const status = (
    <RoomStatusCard>
      <span className="min-w-0 flex-1 truncate text-xs font-bold" role="status">
        {!playing ? "終局" : canPlay ? "あなたの手番" : turn && `${playerName(turn)}の手番`}
        {checked && <span className="ml-1 text-danger">王手</span>}
      </span>
      <span className="shrink-0 whitespace-nowrap text-xs text-muted">CPU Lv{match.level}</span>
      {playing ? (
        <>
          <AppButton
            size="compact"
            appearance="quiet"
            isDisabled={!canPlay}
            onPress={() => setDialog("resign")}
          >
            投了
          </AppButton>
          <AppButton
            size="compact"
            appearance="quiet"
            onPress={() => {
              setNextLevel(match.level);
              setDialog("restart");
            }}
          >
            やり直す
          </AppButton>
        </>
      ) : (
        <AppButton size="compact" appearance="quiet" onPress={() => setResultDismissed(false)}>
          対局結果
        </AppButton>
      )}
      <AppButton
        size="compact"
        appearance="quiet"
        onPress={() => {
          if (playing) void navigate("/");
          else setDialog("leave");
        }}
      >
        退室
      </AppButton>
    </RoomStatusCard>
  );

  return (
    <main
      className={`app-theme ${appThemeClasses[theme]} room-background flex h-dvh flex-col overflow-hidden text-sm text-ink`}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 px-3">
        <h1 className="m-0 text-sm font-bold">
          練習対局 <span className="font-normal text-muted">· この対局は記録されません</span>
        </h1>
        <BrowserSettingsButton
          theme={theme}
          appearanceScope="board"
          showStampSetting={false}
          isOpen={requestedDialog === "settings"}
          onOpenChange={(open) => setDialog(open ? "settings" : null)}
        />
      </header>
      {(session.restoreFailed || session.storageFailed) && (
        <p className="mx-2 my-0 rounded-lg bg-surface px-2 py-1 text-xs" role="status">
          {session.restoreFailed
            ? "前の対局を続けられなかったため、新しい対局を始めました。"
            : "このブラウザでは、再読み込みすると対局を続けられません。"}
        </p>
      )}
      {session.cpuFailure && (
        <div
          className="mx-2 flex items-center justify-center gap-2 text-xs text-danger"
          role="alert"
        >
          {session.cpuFailure === "reload" ? (
            <>
              CPUを読み込めませんでした。アプリが更新された可能性があります。
              <AppButton
                size="compact"
                appearance="secondary"
                onPress={() => preloadRecovery.reload()}
              >
                再読み込み
              </AppButton>
            </>
          ) : (
            <>
              CPUが着手できませんでした。
              <AppButton size="compact" appearance="secondary" onPress={session.retryCpu}>
                再試行
              </AppButton>
            </>
          )}
        </div>
      )}
      <RoomBoardOnlyLayout
        board={board}
        status={status}
        replay={replay.frame && <ReplayCard replay={replay} theme={theme} placement="footer" />}
      />
      {requestedDialog && requestedDialog !== "settings" && (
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
              ? playing
                ? "退室すると、この対局は終了します。"
                : "退室すると、トップへ戻ります。"
              : requestedDialog === "resign"
                ? "投了すると脱落になります。"
                : "この対局を終了し、選んだCPUレベルで新しい対局を始めます。"}
          </p>
          {requestedDialog === "restart" && levelSelector}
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
      {showResults && room.lastRound && (
        <AppDialog
          title="対局結果"
          theme={theme}
          size="compact"
          onClose={() => setResultDismissed(true)}
        >
          <FourShogiGameResultView lastRound={room.lastRound} replay={replay} />
          <p className="my-2 text-xs text-muted">
            この対局は記録されていません。ログインしてオンラインで対局すると、戦績とレートが残ります。
            {!registered && (
              <AppButtonLink to="/login" size="compact" appearance="quiet">
                ログイン
              </AppButtonLink>
            )}
          </p>
          <div className="grid gap-2">
            {levelSelector}
            <AppButton
              size="compact"
              appearance="primary"
              onPress={() => session.start(nextLevel, "rematch")}
            >
              もう一局
            </AppButton>
            <AppButtonLink to={lobbyPath} size="compact">
              オンラインで遊ぶ
            </AppButtonLink>
            <AppButtonLink to={lobbyPath} state={{ roomEntryIntent: "create" }} size="compact">
              友達とルームを作る
            </AppButtonLink>
            <AppButtonLink to="/" size="compact" appearance="quiet">
              トップへ
            </AppButtonLink>
          </div>
        </AppDialog>
      )}
    </main>
  );
}
