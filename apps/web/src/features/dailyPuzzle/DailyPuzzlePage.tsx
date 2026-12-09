import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import type { GameId } from "@tetraboard/protocol/games";
import type { DailyPuzzle } from "@tetraboard/daily-puzzle";
import type { DailyPuzzleRecord } from "@tetraboard/protocol/daily-puzzles";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import { AppButton } from "../../shared/ui/AppButton";
import { AppHeader } from "../../shared/ui/AppHeader";
import { AccountMenu } from "../account/AccountMenu";
import { AppPageLoading, AppPageState } from "../../shared/ui/AppPageState";
import { DailyPuzzleSummary } from "./DailyPuzzleSummary";
import { fetchDailyPuzzle, type DailyPuzzleRound } from "./dailyPuzzleApi";
import {
  dailyPuzzleResultLabels,
  dailyPuzzleResultMarks,
  dailyPuzzleTabs,
  puzzleDateLabel,
} from "./dailyPuzzleRecord";
import { useDailyPuzzleAccount, useDailyPuzzleRecord } from "./useDailyPuzzleRecord";

const Panel = lazy(async () => ({
  default: (await import("./DailyPuzzlePanel")).DailyPuzzlePanel,
}));

type RoundData = {
  round: DailyPuzzleRound;
  puzzles: Map<GameId, DailyPuzzle>;
  initialRecord: { account: string | null; record: DailyPuzzleRecord | null };
};

type LoadState = { type: "loading" | "missing" | "error" } | { type: "ready"; data: RoundData };

export function Component() {
  const { number } = useParams();
  return <DailyPuzzlePage key={number ?? ""} number={number} />;
}

function DailyPuzzlePage({ number }: { number?: string }) {
  const [load, setLoad] = useState<LoadState>({ type: "loading" });
  const account = useDailyPuzzleAccount();
  const [params] = useSearchParams();
  const opened = useRef(false);
  const readAccount = useEffectEvent(() => account);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const viewer = readAccount();

    async function loadRound() {
      try {
        const response =
          number === undefined || /^\d+$/.test(number)
            ? await fetchDailyPuzzle(number ?? "today", signal)
            : null;
        if (signal.aborted) return;
        if (!response) {
          setLoad({ type: "missing" });
          return;
        }
        const { validateDailyPuzzleRound } = await import("./dailyPuzzlePlay");
        const puzzles = validateDailyPuzzleRound(response);
        if (signal.aborted) return;
        setLoad({
          type: "ready",
          data: {
            round: { number: response.number, date: response.date },
            puzzles,
            initialRecord: { account: viewer, record: response.record },
          },
        });
      } catch {
        if (!signal.aborted) setLoad({ type: "error" });
      }
    }

    void loadRound();
    return () => controller.abort();
  }, [number]);

  useEffect(() => {
    if (load.type !== "ready" || opened.current) return;
    opened.current = true;
    sendFunnelEvent({
      name: "daily_puzzle_opened",
      number: load.data.round.number,
      source: params.get("ref") === "share" ? "share" : "direct",
    });
  }, [load, params]);

  if (load.type === "ready") return <PuzzleRound {...load.data} />;
  if (load.type === "loading")
    return <AppPageLoading message="デイリーパズルを読み込んでいます…" />;
  if (load.type === "error") {
    return (
      <AppPageState>
        <p role="alert">デイリーパズルを読み込めませんでした。</p>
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

function PuzzleRound({ round, puzzles, initialRecord }: RoundData) {
  const { results, stats, lastGame, start, finish, select } = useDailyPuzzleRecord(
    round,
    initialRecord,
  );
  const [selection, setSelection] = useState<GameId | null>(null);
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
        <div className="mx-auto flex h-full max-w-[540px] flex-col gap-2">
          <h1 className="m-0 flex shrink-0 items-baseline gap-3 px-1 text-xl font-bold leading-7">
            デイリー #{round.number}{" "}
            <time className="text-sm font-medium text-muted" dateTime={round.date}>
              {puzzleDateLabel(round.date)}
            </time>
          </h1>
          <div
            className="grid shrink-0 grid-cols-6 gap-1 rounded-control bg-surface-muted p-1"
            role="group"
            aria-label="ゲーム"
          >
            {dailyPuzzleTabs.map(([game, label]) => {
              const result = results[game];
              const selected = !showResults && game === activeGame;
              return (
                <button
                  key={game}
                  type="button"
                  className={`flex min-h-10 w-full min-w-0 cursor-pointer appearance-none items-center justify-center gap-0.5 rounded-control border-0 px-0 text-xs font-semibold whitespace-nowrap select-none focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-[-3px] ${selected ? "bg-primary text-primary-foreground shadow-action hover:bg-primary-hover" : "bg-surface-muted text-muted hover:bg-surface-hover hover:text-ink"}`}
                  aria-pressed={selected}
                  aria-label={result ? `${label}（${dailyPuzzleResultLabels[result]}）` : label}
                  onClick={() => {
                    if (game !== activeGame) setWrongMoveGame(null);
                    select(game);
                    setSelection(game);
                  }}
                >
                  {label}
                  {result && (
                    <span className="text-[10px]" aria-hidden="true">
                      {dailyPuzzleResultMarks[result]}
                    </span>
                  )}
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
