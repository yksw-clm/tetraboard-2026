import { useState } from "react";
import { gameCatalog } from "@tetraboard/protocol/games";
import { useAccount } from "../account/useAccount";
import { AppButtonLink } from "../../shared/ui/AppButton";
import { DailyPuzzleResultIcon } from "./DailyPuzzleResultIcon";
import {
  dailyPuzzleTabs,
  localDailyPuzzleRecord,
  pendingResults,
  puzzleDateLabel,
  readLocalProgress,
  shownDailyPuzzleResults,
} from "./dailyPuzzleRecord";
import { useTodayPuzzle } from "./useTodayPuzzle";

export default function DailyPuzzleCard() {
  const { user, loading, error, sessionViewerRef } = useAccount();
  const registered = user !== null && !user.isGuest;
  const account = registered ? (user.profileId ?? user.username ?? sessionViewerRef ?? null) : null;
  const today = useTodayPuzzle(!loading && !error && (!registered || account !== null), account);
  const [nowMs] = useState(() => Date.now());
  if (!today || loading || error || (registered && (!account || !today.record))) return null;
  const progress = readLocalProgress();
  const day = progress[today.number] ?? { date: today.date, started: [], results: {} };
  const results = shownDailyPuzzleResults(day, account, account ? today.record : null);
  const count = Object.keys(results).length;
  const stats =
    account && today.record && pendingResults(progress, account).length === 0
      ? today.record
      : localDailyPuzzleRecord(progress, today, nowMs, account);
  const started = day.started.some((game) => dailyPuzzleTabs.some(([id]) => id === game));
  const label =
    count === dailyPuzzleTabs.length ? "結果を見る" : count > 0 || started ? "続きを解く" : "解く";
  return (
    <section
      aria-label="今日のパズル"
      className="rounded-panel border border-solid border-line bg-white p-4 shadow-panel"
    >
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-lg font-bold">今日のパズル #{today.number}</h2>
        <time className="text-sm text-muted" dateTime={today.date}>
          {puzzleDateLabel(today.date)}
        </time>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {dailyPuzzleTabs.map(([game]) => (
          <div key={game} className="flex min-w-0 items-center gap-1 text-sm">
            {gameCatalog[game].name}
            {results[game] && <DailyPuzzleResultIcon result={results[game]} />}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <span>
          {dailyPuzzleTabs.length}問中{count}問 終えた
        </span>
        <span>連続{stats.streak}日</span>
        <AppButtonLink to="/daily" appearance="primary" size="compact">
          {label}
        </AppButtonLink>
      </div>
    </section>
  );
}
