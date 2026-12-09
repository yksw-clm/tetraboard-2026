import {
  getTournamentSettings,
  legacyTournamentSettings,
  tournamentSettingsDescription,
  tournamentTimeDescription,
  type TournamentSettings,
} from "@tetraboard/protocol";
import { gameCatalog } from "@tetraboard/protocol/games";
import { tournamentDate } from "@tetraboard/protocol/tournament-pages";
import { appThemeClasses, gameThemes } from "../../shared/ui/appTheme";
import { RoomIdentityFields } from "../account/RoomIdentityFields";
import { useEffect, useRef, useState, type MouseEventHandler, type ReactNode } from "react";
import { useLocation, useParams } from "react-router";
import { updatePageMetadata } from "../../seo/pageMetadata";
import { roomSounds, useSoundEffects } from "../../shared/soundEffects";
import {
  tournamentRules,
  type TournamentDetail,
  type TournamentStanding,
} from "@tetraboard/protocol";
import { AppAvatar } from "../../shared/ui/AppAvatar";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";
import { AppDialog } from "../../shared/ui/AppDialog";
import { AppHeader } from "../../shared/ui/AppHeader";
import type { AppNavigationHandler } from "../../shared/ui/AppNavigation";
import { AppIcon } from "../../shared/ui/AppIcon";
import { appPageWidthClasses } from "../../shared/ui/pageLayout";
import { AccountMenu } from "../account/AccountMenu";
import { useAccount } from "../account/useAccount";
import { LobbyFooter } from "../lobby/LobbyFooter";
import { LobbyChat } from "../lobby/LobbyChat";
import { TournamentStatus } from "./TournamentStatus";
import { TournamentRules } from "./TournamentRules";
import { TournamentRooms } from "./TournamentRooms";
import { TournamentPlayer, TournamentStandings } from "./TournamentStandings";
import { tournamentPoints, tournamentRemaining } from "./tournamentPresentation";
import { useTournament } from "./useTournament";

type TournamentState = ReturnType<typeof useTournament>;
function EntryAction({ state }: { state: TournamentState }) {
  const account = useAccount();
  const entered = state.participation.entered;
  return (
    <div className="flex w-full flex-col items-start gap-2 md:w-auto md:max-w-[360px] md:items-end">
      <AppButton
        isDisabled={
          entered ||
          state.participationLoading ||
          state.pending !== null ||
          account.loading ||
          Boolean(account.error)
        }
        isPending={state.pending === "entry"}
        appearance={entered ? "secondary" : "primary"}
        className="w-full min-h-11 whitespace-normal text-center md:w-auto"
        onPress={state.enter}
      >
        {!entered && <AppIcon name="join" className="size-4" />}
        {entered
          ? "エントリー済み"
          : !account.user
            ? "ゲストでエントリー"
            : state.data?.tournament.status === "active"
              ? "エントリーして参加"
              : "エントリー"}
      </AppButton>
    </div>
  );
}
function PersonalStanding({
  row,
  finished,
  game,
}: {
  row: TournamentStanding | null;
  finished: boolean;
  game: TournamentSettings["game"];
}) {
  if (!row) return null;
  return (
    <AppCard className="@container gap-4 border-lobby-play-line bg-[#fffdf7]">
      <h2 className="flex items-center gap-2 text-sm font-bold">
        <AppAvatar
          src={row.avatarUrl}
          frameTarget={
            row.profileId && !row.isGuest
              ? { source: "profile", profileId: row.profileId }
              : undefined
          }
          className="size-7"
        />
        {row.name}さんの{finished ? "最終成績" : "大会成績"}
      </h2>
      <dl className="grid grid-cols-2 gap-4 @min-[480px]:grid-cols-4">
        {[
          [finished ? "最終順位" : "現在の順位", row.rank ? `${row.rank}位` : "未対局"],
          ["勝ち点", `${tournamentPoints(row.pointsUnits)}点`],
          ["対局数", `${row.games}局`],
          ["撃破数", `${row.knockouts}人`],
        ]
          .filter(([label]) => game === "four-shogi" || label !== "撃破数")
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums">{value}</dd>
            </div>
          ))}
      </dl>
    </AppCard>
  );
}
function Awards({ detail }: { detail: TournamentDetail }) {
  const winners = detail.standings.filter((row) => row.rank === 1 || row.rank === 2);
  const tied = winners.filter((row) => row.rank === 1).length > 1;
  if (!detail.tournament.completedCount) return null;
  return (
    <section aria-label="大会の表彰" className="grid gap-4 sm:grid-cols-2">
      {winners.map((row, index) => (
        <AppCard
          key={row.username ?? `deleted-${index}`}
          className={`items-center gap-3 py-6 text-center ${row.rank === 1 ? "border-[#dfbd62] bg-linear-to-br from-[#fffbeb] to-[#fff2c9]" : "bg-[#f9faf9]"}`}
        >
          <AppIcon name="crown" className="size-8 text-brand" />
          <span className="text-xs font-bold tracking-widest text-muted">
            {row.rank === 1 ? (tied ? "同率優勝" : "優勝") : "準優勝"}
          </span>
          <div className="text-xl">
            <TournamentPlayer
              row={row}
              large
              game={getTournamentSettings(detail.tournament).game}
            />
          </div>
          <p className="text-sm text-muted">
            <strong className="text-ink">{tournamentPoints(row.pointsUnits)}点</strong> ·{" "}
            {row.games}局
            {getTournamentSettings(detail.tournament).game === "four-shogi"
              ? ` · ${row.knockouts}撃破`
              : ""}
          </p>
        </AppCard>
      ))}
    </section>
  );
}
function TournamentPlay({ state }: { state: TournamentState }) {
  const account = useAccount();
  const participation = state.participation;
  const closed = state.data!.tournament.status !== "active";
  const waiting = participation.status === "waiting";
  const matched = participation.status === "matched" || participation.status === "playing";
  return (
    <AppCard className="gap-4">
      <h2 className="text-lg font-bold">大会対局</h2>
      {state.queueExpired && (
        <p role="alert" className="text-sm text-danger">
          待機が切れました。対局するには、もう一度「対局する」を押してください。
        </p>
      )}
      {state.participationLoading ? (
        <p role="status" className="text-sm text-muted">
          参加状態を確認しています…
        </p>
      ) : participation.controller === "other" ||
        (participation.status !== "idle" && !state.canControl) ? (
        <>
          <p role="status" className="text-sm text-muted">
            {participation.controller === "other"
              ? "別のタブでマッチング中"
              : "操作を再開するには、このタブへ引き継いでください。"}
          </p>
          <AppButton
            onPress={state.takeOver}
            isDisabled={state.pending !== null || account.loading || Boolean(account.error)}
            isPending={state.pending === "controller"}
          >
            このタブで続ける
          </AppButton>
        </>
      ) : closed && participation.status !== "playing" ? (
        <>
          <p className="text-sm text-muted">
            新しい対局の受付は終了しました。進行中の対局と結果保存の完了を待っています。
          </p>
          <AppButton isDisabled appearance="secondary" className="min-h-12 w-full">
            対局受付終了
          </AppButton>
        </>
      ) : matched ? (
        <>
          <p role="status" className="text-sm text-muted">
            {state.canEnterRoom
              ? "対戦相手が集まりました。ルームへの入室を準備しています。"
              : "参加中の対局があります。参加資格を保存したタブから戻れます。"}
          </p>
          {participation.status === "playing" && state.canEnterRoom ? (
            <AppButton onPress={state.enterRoom}>参加中の対局へ</AppButton>
          ) : null}
        </>
      ) : (
        <>
          <div role="status" className="text-sm leading-relaxed">
            {waiting && <p className="font-bold text-brand">対戦相手を探しています...</p>}
            <p className={waiting ? "mt-1 text-xs text-muted" : "text-muted"}>
              現在{state.data!.tournament.waitingCount}
              人が待機中です。4人そろったら入室のご案内が表示されます。
            </p>
            {waiting && (
              <p className="mt-1 text-xs text-muted">
                このページを開いたままお待ちください。4人そろうと自動で入室します。スマートフォンでほかのアプリに切り替えたり、画面を消したりすると、待機が切れることがあります。
              </p>
            )}
          </div>
          {participation.entered ? (
            <AppButton
              onPress={waiting ? state.cancel : state.queue}
              appearance={waiting ? "secondary" : "primary"}
              isDisabled={state.pending !== null || account.loading || Boolean(account.error)}
              isPending={state.pending === "queue" || state.pending === "cancel"}
              className="min-h-12 w-full"
            >
              <AppIcon name={waiting ? "close" : "join"} />
              {waiting ? "取り消す" : "対局する"}
            </AppButton>
          ) : (
            <EntryAction state={state} />
          )}
        </>
      )}
    </AppCard>
  );
}
function TournamentMatchedDialog({
  onEnter,
  message,
  unavailable,
  game,
}: {
  onEnter: () => void;
  message: string | null;
  unavailable: boolean;
  game: TournamentSettings["game"];
}) {
  const [readyAt] = useState(() => performance.now() + tournamentRules.entryDelayMs);
  useEffect(() => {
    if (unavailable) return;
    const timeout = window.setTimeout(onEnter, Math.max(0, readyAt - performance.now()));
    return () => window.clearTimeout(timeout);
  }, [onEnter, readyAt, unavailable]);
  return (
    <AppDialog
      title="対戦相手が集まりました"
      size="compact"
      theme={gameThemes[game]}
      dismissible={false}
      onClose={() => {}}
    >
      <p className="text-sm text-muted">5秒後に自動で入室します。</p>
      {message && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {message}
        </p>
      )}
      <AppButton className="mt-5 w-full" isDisabled={unavailable} onPress={onEnter}>
        入室する
      </AppButton>
    </AppDialog>
  );
}
const matchTitlePrefix = "【対戦相手が集まりました】";

function updateMatchTitle(original: string | null, show: boolean): string | null {
  const title = document.title;
  const hasPrefix = original !== null && title === matchTitlePrefix + original;
  if (!show) {
    if (hasPrefix) document.title = original;
    return null;
  }
  if (hasPrefix) return original;
  document.title = matchTitlePrefix + title;
  return title;
}

function TournamentContent({ id }: { id: number }) {
  const { pathname } = useLocation();
  const state = useTournament(id);
  const account = useAccount();
  const detail = state.data;
  const tournament = detail?.tournament;
  const settings = tournament ? getTournamentSettings(tournament) : legacyTournamentSettings;
  const game = settings.game;
  const lobbyPath = gameCatalog[game].lobbyPath;
  const activatedOnPage = useSoundEffects();
  const seenMatches = useRef(new Set<string>());
  const hiddenMatch = useRef<string | null>(null);
  const originalTitle = useRef<string | null>(null);
  const matched = state.participation.status === "matched" && state.canEnterRoom;
  const matchKey = matched
    ? `${state.participation.operationId}:${state.participation.matchId}`
    : null;
  useEffect(() => {
    const visibilityChanged = () => {
      if (document.visibilityState !== "visible") return;
      hiddenMatch.current = null;
      originalTitle.current = updateMatchTitle(originalTitle.current, false);
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      originalTitle.current = updateMatchTitle(originalTitle.current, false);
    };
  }, []);
  useEffect(() => {
    if (tournament) updatePageMetadata(pathname, undefined, undefined, { ...tournament, game });
    if (matchKey && !seenMatches.current.has(matchKey)) {
      seenMatches.current.add(matchKey);
      if (document.visibilityState !== "visible") {
        hiddenMatch.current = matchKey;
        if (activatedOnPage.current) roomSounds.playMatchNotification();
      }
    }
    originalTitle.current = updateMatchTitle(
      originalTitle.current,
      matchKey !== null && matchKey === hiddenMatch.current,
    );
  }, [game, pathname, tournament, matchKey, activatedOnPage]);
  return (
    <TournamentPageLayout
      game={game}
      onNavigate={(to, navigationState) => void state.returnToLobby(to, navigationState)}
      onLogoClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.shiftKey ||
          event.defaultPrevented
        )
          return;
        event.preventDefault();
        void state.returnToLobby(lobbyPath);
      }}
    >
      <main className={`${appPageWidthClasses} flex flex-col gap-5 py-6 max-sm:gap-4`}>
        <AppButton
          onPress={() => void state.returnToLobby(lobbyPath)}
          appearance="quiet"
          className="self-start px-0"
        >
          <AppIcon name="arrow" className="rotate-180" />
          {gameCatalog[game].name}ロビーへ
        </AppButton>
        {state.returnReason === "unavailable" && (
          <p role="status" className="text-sm text-muted">
            接続がそろわず対局が成立しませんでした。待機状況を確認し、もう一度対局できます。
          </p>
        )}
        {state.returnReason === "transferred" && (
          <p role="status" className="text-sm text-muted">
            別のタブへ操作を引き継ぎました。
          </p>
        )}
        {account.error && (
          <p role="alert" className="text-sm text-danger">
            {account.error}
            <AppButton
              appearance="quiet"
              size="compact"
              onPress={() => void account.refresh("tournament")}
            >
              ログイン状態を再確認
            </AppButton>
          </p>
        )}
        {(state.error || state.message) && (
          <p role="alert" className="text-sm text-danger">
            {state.error ?? state.message}
            <AppButton appearance="quiet" size="compact" onPress={() => void state.refresh()}>
              再取得
            </AppButton>
          </p>
        )}
        {!detail || !tournament ? (
          !state.error && <p role="status">大会を読み込んでいます…</p>
        ) : (
          <>
            <AppCard className="gap-5 p-6 max-sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <TournamentStatus stage={tournament.status} game={game} />
                <span className="text-xs text-muted">大会 #{tournament.id}</span>
              </div>
              <div className="grid items-center gap-5 md:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <h1 className="text-[28px] leading-[1.5] wrap-anywhere max-sm:text-[23px]">
                    {tournament.name}
                  </h1>
                  <p className="mt-2 text-sm text-muted">
                    {tournamentSettingsDescription(settings)}
                  </p>
                  <p className="mt-2 flex items-center gap-2 text-sm text-muted">
                    <AppIcon name="clock" className="size-4" />
                    <span>
                      {tournamentDate(tournament.startsAtMs, tournament.endsAtMs, {
                        showTimeZone: false,
                      })}
                    </span>
                  </p>
                </div>
                <div className="flex flex-col items-start gap-3 text-left md:items-end md:text-right">
                  <p className="flex flex-wrap items-baseline justify-start gap-x-1 text-sm text-muted md:justify-end">
                    {(tournament.status === "active" || tournament.status === "upcoming") && (
                      <span>現在</span>
                    )}
                    <strong className="text-[36px] leading-none font-bold text-ink tabular-nums">
                      {tournament.entryCount}
                    </strong>
                    <span>
                      {tournament.status === "active"
                        ? "人が参加中"
                        : tournament.status === "upcoming"
                          ? "人がエントリー中"
                          : "人がエントリー"}
                    </span>
                  </p>
                  {tournament.status === "upcoming" && <EntryAction state={state} />}
                </div>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-solid border-line pt-4 text-xs text-muted">
                <span className="flex items-center gap-1.5">
                  <AppIcon name="users" className="size-4" />
                  ランダムマッチ
                </span>
                <span>{tournamentTimeDescription(settings)}</span>
                <span>途中参加OK</span>
              </div>
              {tournament.description && (
                <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-ink-secondary">
                  {tournament.description}
                </p>
              )}
            </AppCard>
            <div
              role="status"
              className="rounded-panel border border-solid border-lobby-play-line bg-surface-muted px-5 py-4"
            >
              <p className="text-sm font-bold text-brand">
                {tournament.status === "upcoming"
                  ? `${new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(tournament.startsAtMs)} 開始`
                  : tournament.status === "active"
                    ? `大会開催中 · ${tournamentRemaining(tournament)}`
                    : tournament.status === "settling"
                      ? `進行中${tournament.playingCount}局・保存待ち${tournament.pendingCount}局の完了を待っています`
                      : tournament.completedCount
                        ? "大会が終了しました。ご参加ありがとうございました！"
                        : "今回は対局不成立となりました"}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                {tournament.status === "upcoming"
                  ? "開催前です。エントリーは参加予約です。開始後、このページから対局できます。途中からでも参加できます。"
                  : tournament.status === "active"
                    ? `現在${tournament.playingCount}局が対局中です。`
                    : tournament.status === "settling"
                      ? "大会の対局開始受付は終了しました。すべての結果がそろうまで順位は暫定です。"
                      : tournament.completedCount
                        ? "すべての対象対局の結果が確定しました。大会の結果は、いつでもこのページで確認できます。"
                        : "有効対局がなかったため、表彰はありません。"}
              </p>
            </div>
            {(tournament.status === "active" || tournament.status === "settling") && (
              <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <div className="flex min-w-0 flex-col gap-5">
                  <TournamentPlay state={state} />
                  <PersonalStanding game={game} row={detail.self} finished={false} />
                </div>
                <TournamentStandings
                  key={`${id}:${account.user?.username ?? "guest"}`}
                  detail={detail}
                />
              </div>
            )}
            {(tournament.status === "active" || tournament.status === "settling") && (
              <TournamentRooms key={`rooms:${id}`} tournamentId={tournament.id} game={game} />
            )}
            {tournament.status === "finished" && (
              <>
                <Awards detail={detail} />
                <PersonalStanding game={game} row={detail.self} finished />
                <TournamentStandings
                  key={`${id}:${account.user?.username ?? "guest"}`}
                  detail={detail}
                />
              </>
            )}
            <TournamentRules description={tournament.rulesDescription} settings={settings} />
            <LobbyChat
              key={id}
              tournament={{
                id: tournament.id,
                onEnter: state.enter,
                entryAvailable: tournament.status === "upcoming" || tournament.status === "active",
                entryDisabled:
                  state.participationLoading ||
                  state.pending !== null ||
                  account.loading ||
                  Boolean(account.error),
              }}
            />
            {tournament.status === "finished" && (
              <AppCard className="items-start gap-2">
                <h2 className="text-base font-bold">また、四人将棋で会いましょう。</h2>
                <p className="text-sm text-muted">
                  {detail.nextTournament
                    ? `次回：${detail.nextTournament.name} · ${tournamentDate(detail.nextTournament.startsAtMs, detail.nextTournament.endsAtMs)}`
                    : "次回の大会は、開催が決まり次第ロビーでお知らせします。"}
                </p>
                {detail.nextTournament && (
                  <AppButtonLink to={`/tournaments/${detail.nextTournament.id}`}>
                    次回大会の詳細へ
                  </AppButtonLink>
                )}
                <AppButtonLink to={lobbyPath} className="mt-2">
                  {gameCatalog[game].name}ロビーへ
                  <AppIcon name="arrow" className="size-4" />
                </AppButtonLink>
              </AppCard>
            )}
          </>
        )}
        {state.entryDialog && (
          <AppDialog
            title="大会にエントリー"
            size="compact"
            theme={gameThemes[game]}
            busy={state.pending === "entry"}
            onClose={state.closeEntryDialog}
          >
            <p className="mb-3 text-sm font-bold">{tournament?.name}</p>
            <p className="mb-3 text-sm">{tournamentSettingsDescription(settings)}</p>
            <RoomIdentityFields
              name={state.guestName}
              onChange={state.setGuestName}
              busy={state.pending === "entry"}
            />
            {(state.message || state.error || account.error) && (
              <p role="alert" className="mt-3 text-sm text-danger">
                {state.message ?? state.error ?? account.error}
              </p>
            )}
            <AppButton
              className="mt-5 w-full"
              isPending={state.pending === "entry"}
              isDisabled={
                state.pending !== null ||
                account.loading ||
                Boolean(account.error) ||
                !tournament ||
                !["upcoming", "active"].includes(tournament.status)
              }
              onPress={state.confirmEntry}
            >
              エントリーする
            </AppButton>
          </AppDialog>
        )}
        {matched && (
          <TournamentMatchedDialog
            game={game}
            key={`${account.user?.profileId ?? account.user?.username}:${state.participation.operationId}:${state.participation.matchId}:${state.participation.roomId}`}
            onEnter={state.enterRoom}
            message={state.message}
            unavailable={account.loading || Boolean(account.error)}
          />
        )}
        <LobbyFooter>{null}</LobbyFooter>
      </main>
    </TournamentPageLayout>
  );
}
function TournamentPageLayout({
  children,
  onLogoClick,
  onNavigate,
  game = "four-shogi",
}: {
  children: ReactNode;
  game?: TournamentSettings["game"];
  onLogoClick?: MouseEventHandler<HTMLAnchorElement>;
  onNavigate?: AppNavigationHandler;
}) {
  return (
    <div className="app-theme min-h-dvh text-[15px] leading-[1.6] text-ink">
      <AppHeader
        homeTo={gameCatalog[game].lobbyPath}
        homeLabel={`TetraBoard ${gameCatalog[game].name}のロビー`}
        theme={gameThemes[game]}
        onLogoClick={onLogoClick}
        onNavigate={onNavigate}
      >
        <AccountMenu lobbyGame={game} />
      </AppHeader>
      <div
        className={`${appThemeClasses[gameThemes[game]]} lobby-background min-h-[calc(100dvh-69px)] text-ink`}
      >
        {children}
      </div>
    </div>
  );
}
export function TournamentPage() {
  const { id: value } = useParams();
  const id = value && /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(id) ? (
    <TournamentContent key={id} id={id} />
  ) : (
    <TournamentPageLayout>
      <main className={`${appPageWidthClasses} py-6`}>
        <p>大会が見つかりません。</p>
        <AppButtonLink to="/games/four-shogi">四人将棋ロビーへ</AppButtonLink>
      </main>
    </TournamentPageLayout>
  );
}
