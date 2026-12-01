import { Link } from "react-router";
import { useId, useState, type ReactNode } from "react";
import { gameCatalog, gameIds, type GameId } from "@tetraboard/protocol/games";
import {
  isRatedMatchmakingGame,
  ratedMatchmakingRules,
  type RatedMatchmakingGame,
} from "@tetraboard/protocol";
import { AppButton } from "../../shared/ui/AppButton";
import { AppIcon } from "../../shared/ui/AppIcon";
import { LobbyBoardPreview } from "./LobbyBoardPreview";
import type { LobbyGameRatingsState } from "./useLobbyGameRatings";

const preferredOrder: readonly GameId[] = [
  "four-shogi",
  "four-reversi",
  "four-gomoku",
  "shogi",
  "reversi",
  "gomoku",
];
const displayOrder = [
  ...preferredOrder,
  ...gameIds.filter((game) => !preferredOrder.includes(game)),
];
const previewCount = 6;

function GameRating({
  game,
  ratings,
}: {
  game: RatedMatchmakingGame;
  ratings: LobbyGameRatingsState;
}) {
  if (ratings.error)
    return <span className="text-xs font-normal text-muted">取得できませんでした</span>;
  if (ratings.loading && !ratings.games)
    return <span aria-hidden="true" className="h-4 w-20 max-w-full rounded bg-surface-muted" />;
  if (!ratings.registered) return null;
  const summary = ratings.games?.[game].summary;
  if (!summary || summary.status === "error")
    return <span className="text-xs font-normal text-muted">取得できませんでした</span>;
  if (summary.status === "rated")
    return (
      <span className="flex min-w-0 items-center gap-1 text-sm font-bold tabular-nums">
        <AppIcon name="trophy" className="size-4" />
        <span className="sr-only">現在のレート </span>
        <span className="min-w-0">{summary.rating}</span>
      </span>
    );
  return (
    <span className="text-xs font-normal text-muted tabular-nums">
      {summary.games === 0 ? "認定前" : "認定中"} {summary.games}/
      {ratedMatchmakingRules[game].placementGames}局
    </span>
  );
}

function RatedGameDetails({ game, ratings }: { game: GameId; ratings: LobbyGameRatingsState }) {
  if (!isRatedMatchmakingGame(game)) return null;
  const enabled = ratings.games?.[game].enabled;
  const status =
    enabled === undefined
      ? ratings.error
        ? "受付状況不明"
        : "受付確認中"
      : enabled
        ? null
        : "受付停止中";
  return (
    <>
      <GameRating game={game} ratings={ratings} />
      <span className="flex flex-col items-start gap-0.5 text-[11px] leading-tight text-muted">
        <span
          className={`rounded-full px-2 py-0.5 ${enabled ? "bg-brand/10 text-brand" : "bg-surface-muted"}`}
        >
          レート戦
        </span>
        {status && <span className="font-normal">{status}</span>}
      </span>
    </>
  );
}

export function HomeGameList({ children, mobile }: { children: ReactNode[]; mobile: boolean }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const canExpand = mobile && children.length > previewCount;
  return (
    <>
      <div
        id={id}
        className="grid grid-cols-3 gap-3 [@media(max-width:767px)]:grid-cols-2 [@media(max-width:767px)]:gap-2"
      >
        {canExpand && !expanded ? children.slice(0, previewCount) : children}
      </div>
      {canExpand && (
        <AppButton
          appearance="secondary"
          className="mt-2 min-h-11 w-full text-sm"
          aria-controls={id}
          aria-expanded={expanded}
          onPress={() => setExpanded((value) => !value)}
        >
          {expanded ? "閉じる" : `残り${children.length - previewCount}ゲームを表示`}
          <AppIcon name="chevronDown" className={expanded ? "rotate-180" : undefined} />
        </AppButton>
      )}
    </>
  );
}

export function LobbyGameGrid({
  create = false,
  mobile = false,
  ratings,
}: {
  create?: boolean;
  mobile?: boolean;
  ratings?: LobbyGameRatingsState;
}) {
  const cards = displayOrder.map((game) => {
    const board = (
      <LobbyBoardPreview
        game={game}
        compact
        className={create ? undefined : "[@media(max-width:767px)]:w-8"}
      />
    );
    return (
      <Link
        key={game}
        to={gameCatalog[game].lobbyPath}
        state={create ? { roomEntryIntent: "create" } : undefined}
        className={`flex min-w-0 items-center rounded-[18px] border border-solid border-line bg-white text-sm font-bold text-ink no-underline transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary ${
          create
            ? "flex-col gap-4 px-2 py-5 text-center"
            : "min-h-16 gap-4 px-4 py-3 leading-tight [@media(max-width:767px)]:gap-2 [@media(max-width:767px)]:rounded-xl [@media(max-width:767px)]:px-2 [@media(max-width:767px)]:py-2 [@media(max-width:767px)]:text-xs"
        }`}
      >
        {create ? <div className="flex h-[70px] items-center justify-center">{board}</div> : board}
        <div
          className={
            create
              ? "flex flex-col items-center"
              : "flex min-w-0 flex-1 flex-col items-start gap-1 wrap-anywhere"
          }
        >
          <span>
            {gameCatalog[game].name}
            {(game === "four-reversi" || game === "reversi") && (
              <span className="block text-xs">（オセロ）</span>
            )}
          </span>
          {!create && ratings && <RatedGameDetails game={game} ratings={ratings} />}
        </div>
      </Link>
    );
  });
  return create ? (
    <div className="grid grid-cols-3 gap-3">{cards}</div>
  ) : (
    <HomeGameList mobile={mobile}>{cards}</HomeGameList>
  );
}
