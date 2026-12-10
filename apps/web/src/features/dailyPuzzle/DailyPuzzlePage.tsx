import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
import type { DailyPuzzle } from "@tetraboard/daily-puzzle";
import { dailyPuzzleDate, dailyPuzzleDayStartMs } from "@tetraboard/daily-puzzle/schedule";
import type { DailyPuzzleRecord } from "@tetraboard/protocol/daily-puzzles";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import { AppButton } from "../../shared/ui/AppButton";
import { AppHeader } from "../../shared/ui/AppHeader";
import { AccountMenu } from "../account/AccountMenu";
import { AppPageLoading, AppPageState } from "../../shared/ui/AppPageState";
import { preloadRecovery } from "../../shared/preloadRecovery";
import { useAccount } from "../account/useAccount";
import { DailyPuzzleSummary } from "./DailyPuzzleSummary";
import { DailyPuzzleResultIcon } from "./DailyPuzzleResultIcon";
import { fetchDailyPuzzle, type DailyPuzzleRound } from "./dailyPuzzleApi";
import {
  dailyPuzzleGridColumns,
  dailyPuzzleResultLabels,
  dailyPuzzleTabs,
  puzzleDateLabel,
} from "./dailyPuzzleRecord";
import { useDailyPuzzleRecord } from "./useDailyPuzzleRecord";

const Panel = lazy(async () => ({
  default: (await import("./DailyPuzzlePanel")).DailyPuzzlePanel,
}));

const tabAppearances = {
  selected: "border-brand bg-entry-selection-surface text-ink ring-1 ring-inset ring-brand",
  cleared: "border-entry-selection-line bg-surface-input text-ink hover:bg-entry-selection-surface",
  gave_up: "border-input bg-surface-muted text-ink-secondary hover:bg-surface-hover",
  unfinished: "border-input bg-surface-input text-ink hover:bg-surface-hover",
};

type RoundData = {
  round: DailyPuzzleRound;
  puzzles: Map<GameId, DailyPuzzle>;
  initialRecord: DailyPuzzleRecord | null;
};

type LoadState =
  | { type: "missing" | "error" }
  | { type: "ready"; data: RoundData }
  | { type: "preload-error"; error: unknown };

export function Component() {
  const { number } = useParams();
  const { user, loading, error, sessionViewerRef, refresh } = useAccount();
  const [params] = useSearchParams();
  const opened = useRef<string | null>(null);
  const source = params.get("ref") === "share" ? "share" : "direct";
  const onOpened = useCallback(
    (roundNumber: number) => {
      const key = `${number ?? "today"}:${roundNumber}`;
      if (opened.current === key) return;
      opened.current = key;
      sendFunnelEvent({ name: "daily_puzzle_opened", number: roundNumber, source });
    },
    [number, source],
  );
  const registered = user !== null && !user.isGuest;
  const account = registered ? (user.profileId ?? user.username ?? sessionViewerRef ?? null) : null;
  if (loading) return <DailyPuzzleLoading />;
  if (error || (registered && account === null)) {
    return (
      <AppPageState>
        <p role="alert">{error ?? "ログイン状態を確認できませんでした。"}</p>
        <AppButton onPress={() => void refresh("daily-puzzle")}>再試行</AppButton>
      </AppPageState>
    );
  }
  return (
    <DailyPuzzlePage
      key={JSON.stringify([number, account])}
      number={number}
      account={account}
      onOpened={onOpened}
      initialGame={dailyPuzzleTabs.find(([game]) => game === params.get("game"))?.[0]}
    />
  );
}

function DailyPuzzleLoading() {
  return <AppPageLoading message="今日のパズルを読み込んでいます…" />;
}

function DailyPuzzlePage({
  number,
  account,
  onOpened,
  initialGame,
}: {
  number?: string;
  account: string | null;
  onOpened: (roundNumber: number) => void;
  initialGame?: GameId;
}) {
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{ revision: number; state: LoadState }>();
  const load = loaded?.revision === revision ? loaded.state : undefined;
  const loadedDate = load?.type === "ready" ? load.data.round.date : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    function apply(state: LoadState) {
      if (!signal.aborted) setLoaded({ revision, state });
    }

    async function loadRound() {
      try {
        const response =
          number === undefined || /^\d+$/.test(number)
            ? await fetchDailyPuzzle(number ?? "today", signal)
            : null;
        if (signal.aborted) return;
        if (!response) {
          apply({ type: "missing" });
          return;
        }
        if (account !== null && response.record === null) {
          apply({ type: "error" });
          return;
        }
        const { validateDailyPuzzleRound } = await import("./dailyPuzzlePlay");
        const puzzles = validateDailyPuzzleRound(response);
        apply({
          type: "ready",
          data: {
            round: { number: response.number, date: response.date },
            puzzles,
            initialRecord: response.record,
          },
        });
      } catch (error) {
        apply(
          preloadRecovery.isPreloadError(error)
            ? { type: "preload-error", error }
            : { type: "error" },
        );
      }
    }

    void loadRound();
    return () => controller.abort();
  }, [number, account, revision]);

  useEffect(() => {
    if (number !== undefined) return;
    const displayedDate = loadedDate ?? dailyPuzzleDate(Date.now());
    let timeout: number;
    let refreshing = false;

    function schedule() {
      const now = Date.now();
      const midnight = dailyPuzzleDayStartMs(dailyPuzzleDate(now)) + 86400000;
      timeout = window.setTimeout(checkDate, midnight - now);
    }

    function checkDate() {
      if (refreshing) return;
      window.clearTimeout(timeout);
      if (dailyPuzzleDate(Date.now()) !== displayedDate) {
        refreshing = true;
        setRevision((value) => value + 1);
      } else schedule();
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") checkDate();
    }

    schedule();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [number, loadedDate, revision]);

  useEffect(() => {
    if (load?.type === "ready") onOpened(load.data.round.number);
  }, [load, onOpened]);

  if (!load) return <DailyPuzzleLoading />;
  if (load.type === "preload-error") throw load.error;
  if (load.type === "ready") {
    return (
      <PuzzleRound
        key={load.data.round.number}
        account={account}
        initialGame={initialGame}
        {...load.data}
      />
    );
  }
  if (load.type === "error") {
    return (
      <AppPageState>
        <p role="alert">今日のパズルを読み込めませんでした。</p>
      </AppPageState>
    );
  }
  return (
    <>
      <p>ページが見つかりません。</p>
      <p>
        <Link to="/">ロビーへ</Link>
      </p>
    </>
  );
}

function PuzzleRound({
  round,
  puzzles,
  initialRecord,
  account,
  initialGame,
}: RoundData & { account: string | null; initialGame?: GameId }) {
  const { results, stats, lastGame, start, finish, select } = useDailyPuzzleRecord(
    round,
    account,
    initialRecord,
  );
  const [selection, setSelection] = useState<GameId | null>(initialGame ?? null);
  const [visited, setVisited] = useState<GameId[]>([]);
  const [wrongMoveGame, setWrongMoveGame] = useState<GameId | null>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const focusResultsOnCompletion = useRef(false);
  const firstUnfinished = dailyPuzzleTabs.find(([game]) => !results[game])?.[0];
  const allFinished = firstUnfinished === undefined;
  const activeGame = selection ?? firstUnfinished;
  const showResults = allFinished && !selection;

  useEffect(() => {
    if (!showResults || !focusResultsOnCompletion.current) return;
    focusResultsOnCompletion.current = false;
    resultsHeading.current?.focus({ preventScroll: true });
  }, [showResults]);

  return (
    <div className="app-theme lobby-background flex h-[calc(100dvh-var(--app-mobile-nav-space,0px))] flex-col text-ink">
      <AppHeader homeTo="/" homeLabel="ロビーへ">
        <AccountMenu />
      </AppHeader>
      <main className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="mx-auto flex h-full max-w-[660px] flex-col gap-2">
          <h1 className="m-0 flex shrink-0 items-baseline gap-3 px-1 text-xl font-bold leading-7">
            今日のパズル #{round.number}{" "}
            <time className="text-sm font-medium text-muted" dateTime={round.date}>
              {puzzleDateLabel(round.date)}
            </time>
          </h1>
          <div
            className="grid shrink-0 gap-1"
            style={{ gridTemplateColumns: dailyPuzzleGridColumns }}
            role="group"
            aria-label="ゲーム"
          >
            {dailyPuzzleTabs.map(([game]) => {
              const label = gameCatalog[game].name;
              const result = results[game];
              const selected = !showResults && game === activeGame;
              const appearance = tabAppearances[selected ? "selected" : (result ?? "unfinished")];
              return (
                <button
                  key={game}
                  type="button"
                  className={`flex min-h-10 w-full min-w-0 cursor-pointer appearance-none items-center justify-center gap-1 rounded-control border border-solid px-1 text-xs font-semibold whitespace-nowrap select-none focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-[-3px] ${appearance}`}
                  aria-pressed={selected}
                  aria-label={result ? `${label}（${dailyPuzzleResultLabels[result]}）` : label}
                  onClick={() => {
                    if (game !== activeGame) setWrongMoveGame(null);
                    select(game);
                    setSelection(game);
                  }}
                >
                  {label}
                  {result && <DailyPuzzleResultIcon result={result} />}
                </button>
              );
            })}
          </div>
          <Suspense
            fallback={
              <p className="text-center text-sm" role="status">
                盤を読み込んでいます…
              </p>
            }
          >
            {dailyPuzzleTabs.map(([game]) =>
              game === activeGame || (visited.includes(game) && !results[game]) ? (
                <div className="min-h-0 flex-1" hidden={game !== activeGame} key={game}>
                  <Panel
                    puzzle={puzzles.get(game)!}
                    result={results[game]}
                    showWrongMove={game === wrongMoveGame}
                    onMoveChecked={(wrong) => {
                      setWrongMoveGame(wrong ? game : null);
                      if (!visited.includes(game)) setVisited((current) => [...current, game]);
                      start(game);
                    }}
                    onFinish={(result) => {
                      if (activeGame === game) select(game);
                      if (finish(game, result)) {
                        focusResultsOnCompletion.current = true;
                        setSelection(null);
                      } else if (!selection) setSelection(game);
                    }}
                  />
                </div>
              ) : null,
            )}
          </Suspense>
          {showResults && (
            <DailyPuzzleSummary
              {...round}
              game={lastGame ?? dailyPuzzleTabs[0][0]}
              results={results}
              stats={stats}
              headingRef={resultsHeading}
            />
          )}
          {allFinished && !showResults && (
            <AppButton
              size="compact"
              className="self-center"
              appearance="quiet"
              onPress={() => setSelection(null)}
            >
              結果に戻る
            </AppButton>
          )}
        </div>
      </main>
    </div>
  );
}
