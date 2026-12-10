import { matchmakingPath } from "../matchmaking/paths";

import { lazy, Suspense, useState, useSyncExternalStore } from "react";
import { Link, useNavigate } from "react-router";
import type { LobbyRoomCard } from "@tetraboard/protocol/general-lobby";
import { AppHeader } from "../../shared/ui/AppHeader";
import { BrandMark } from "../../shared/ui/BrandMark";
import { BrandWordmark } from "../../shared/ui/BrandWordmark";
import { appPageWidthClasses } from "../../shared/ui/pageLayout";
import { AccountMenu } from "../account/AccountMenu";
import { useAccount } from "../account/useAccount";
import { LobbyFooter } from "./LobbyFooter";
import { LobbyGameListHeading } from "./LobbyGameListHeading";
import { LobbyGameGrid } from "./LobbyGameGrid";
import { AppDialog } from "../../shared/ui/AppDialog";
import { GeneralLobbyRooms } from "./GeneralLobbyRooms";
import { useGeneralLobbyRooms } from "./useGeneralLobbyRooms";
import { useRoomEntry } from "./useRoomEntry";
import { RoomEntryDialog, preloadRoomEntryDialog } from "./lobbyDialogs";
import { useIdlePreload } from "../../shared/ui/preloadableComponent";
import { RecentMatches } from "../matches/RecentMatches";
import { TournamentList } from "../tournaments/TournamentList";
import { LazyTournamentLobbyBand } from "../tournaments/LazyTournamentLobbyBand";

import { gameThemes } from "../../shared/ui/appTheme";
import { AppButton } from "../../shared/ui/AppButton";
import { XIcon } from "../../shared/ui/XIcon";
import { useLobbyGameRatings } from "./useLobbyGameRatings";

const DailyPuzzleCard = lazy(() =>
  import("../dailyPuzzle/DailyPuzzleCard").catch(() => ({ default: () => null })),
);

const mobileQuery = "(max-width: 767px)";
function subscribeToMobile(onChange: () => void) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
const isMobile = () => window.matchMedia(mobileQuery).matches;
const isServerMobile = () => false;

export function GeneralLobbyPage() {
  const rooms = useGeneralLobbyRooms(),
    account = useAccount(),
    navigate = useNavigate();
  const [selected, setSelected] = useState<LobbyRoomCard | null>(null);
  const entry = useRoomEntry(selected?.game);
  const [selectingGame, setSelectingGame] = useState(false);
  useIdlePreload(preloadRoomEntryDialog);
  const mobile = useSyncExternalStore(subscribeToMobile, isMobile, isServerMobile);
  const ratings = useLobbyGameRatings();
  const ratingsFailed =
    ratings.error ||
    Object.values(ratings.games ?? {}).some(({ summary }) => summary?.status === "error");
  const sections = {
    tournaments: <TournamentList key="tournaments" game="all" />,
    matches: <RecentMatches key="matches" game="all" />,
  };
  const order = mobile
    ? (["matches", "tournaments"] as const)
    : (["tournaments", "matches"] as const);
  function roomAction(room: LobbyRoomCard, intent: "join" | "watch") {
    if (intent === "watch") {
      void navigate(`/rooms/${room.id}?invite=${room.instanceId}&watch=1`);
      return;
    }
    if (room.matchmaking) {
      void navigate(matchmakingPath(room.game));
      return;
    }
    if (room.tournamentId) {
      void navigate(`/tournaments/${room.tournamentId}`);
      return;
    }
    entry.clearMessage();
    setSelected(room);
  }
  return (
    <div className="app-theme min-h-dvh text-[15px] leading-[1.6] text-ink">
      <AppHeader homeTo="/" homeLabel="TetraBoard 総合ロビー">
        <AccountMenu />
      </AppHeader>
      <div className="lobby-background">
        <main
          className={`${appPageWidthClasses} mx-auto flex flex-col gap-[22px] px-6 py-6 [@media(max-width:767px)]:px-4`}
        >
          <div className="flex items-center gap-4">
            <span
              aria-hidden="true"
              className="grid size-14 shrink-0 place-items-center rounded-panel border border-solid border-line bg-white shadow-panel [@media(max-width:767px)]:size-11"
            >
              <BrandMark size={42} className="block [@media(max-width:767px)]:size-8" />
            </span>
            <h1 aria-label="TetraBoard" className="flex">
              <BrandWordmark className="h-7 [@media(max-width:767px)]:h-[21px]" />
            </h1>
          </div>
          <p className="text-sm text-muted">
            将棋・リバーシ・五目並べを、二人でも四人でも。気軽に対戦や観戦を楽しめるオンラインボードゲームサイトです。
            <a
              href="https://x.com/tetraboard"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="TetraBoard公式X（@tetraboard、新しいタブで開く）"
              title="TetraBoard公式X（@tetraboard）"
              className="flex min-h-11 w-fit items-center gap-1.5 rounded-control text-xs text-muted no-underline hover:text-ink focus-visible:outline-[3px] focus-visible:outline-focus [&_svg]:size-3.5"
            >
              <XIcon />
              <span>@tetraboard</span>
            </a>
          </p>
          <Suspense fallback={null}>
            <DailyPuzzleCard />
          </Suspense>
          <LazyTournamentLobbyBand />
          <section aria-labelledby="game-list-title" className="min-w-0">
            <LobbyGameListHeading />
            <LobbyGameGrid mobile={mobile} ratings={ratings} />
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              {!account.loading && !account.error && !ratings.registered && (
                <Link to="/login" className="text-brand underline">
                  ログインすると自分のレートを確認できます
                </Link>
              )}
              {ratings.loading && <span role="status">レート情報を読み込んでいます…</span>}
              {ratingsFailed && (
                <AppButton
                  appearance="quiet"
                  size="compact"
                  isPending={ratings.loading}
                  onPress={() => void ratings.retry()}
                >
                  レート情報を再取得
                </AppButton>
              )}
            </div>
          </section>
          <GeneralLobbyRooms
            page={rooms}
            onRoomAction={roomAction}
            onCreate={() => setSelectingGame(true)}
          />
          {order.map((section) => sections[section])}
          <LobbyFooter>
            <Link to="/feedback" className="inline-flex min-h-11 items-center text-brand underline">
              不具合・ご意見
            </Link>
          </LobbyFooter>
        </main>
      </div>
      {selectingGame && (
        <AppDialog title="ゲームを選択" onClose={() => setSelectingGame(false)}>
          <LobbyGameGrid create />
        </AppDialog>
      )}
      {selected && (
        <Suspense
          fallback={
            <span role="status" className="sr-only">
              画面を読み込んでいます…
            </span>
          }
        >
          <RoomEntryDialog
            game={selected.game}
            theme={gameThemes[selected.game]}
            intent="join"
            selectedRoomId={selected.id}
            {...entry}
            busy={entry.isSubmitting !== null}
            unavailable={account.loading || Boolean(account.error)}
            onNameChange={entry.setName}
            onRoomCodeChange={entry.setRoomCode}
            onModeChange={entry.setMode}
            onTimeControlChange={entry.setTimeControl}
            onClose={() => setSelected(null)}
            onSubmit={(avatarPresetId) =>
              void entry.submitRoom("join", selected.id, selected.instanceId, avatarPresetId)
            }
          />
        </Suspense>
      )}
    </div>
  );
}
