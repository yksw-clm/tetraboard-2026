import { useEffect, useRef, useState, type Ref } from "react";
import type { DailyPuzzleRecord, DailyPuzzleResultInput } from "@tetraboard/protocol/daily-puzzles";
import { practicePath, type GameId } from "@tetraboard/protocol/games";
import { publicOrigin } from "../../seo/lobbyMetadata";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import {
  dailyPuzzleResultLabels,
  dailyPuzzleResultMarks,
  dailyPuzzleTabs,
  puzzleDateLabel,
} from "./dailyPuzzleRecord";

export type PuzzleResults = Partial<Record<GameId, DailyPuzzleResultInput["result"]>>;

export function DailyPuzzleSummary({
  number,
  date,
  game,
  results,
  stats,
  headingRef,
}: {
  number: number;
  date: string;
  game: GameId;
  results: PuzzleResults;
  stats: DailyPuzzleRecord | null;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const [copyStatus, setCopyStatus] = useState("");
  const copyTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
  const cleared = Object.values(results).filter((result) => result === "cleared").length;
  const headline = `6問中${cleared}問クリア`;
  const cells = dailyPuzzleTabs.map(([id, label]) => {
    const result = results[id]!;
    return {
      id,
      label,
      mark: dailyPuzzleResultMarks[result],
      status: dailyPuzzleResultLabels[result],
    };
  });
  const shareCells = cells.map(({ label, mark }) => `${label}${mark}`);
  const shareText = stats
    ? [
        `TetraBoard デイリー #${number}（${puzzleDateLabel(date)}）`,
        shareCells.slice(0, 3).join(" "),
        shareCells.slice(3).join(" "),
        `${headline} ・ 連続${stats.streak}日`,
        `${publicOrigin.replace(/^https:\/\//, "").replace(/\/$/, "")}/daily/${number}?ref=share`,
      ].join("\n")
    : null;
  const rate =
    stats && stats.finishedCount > 0
      ? Math.floor((100 * stats.clearedCount) / stats.finishedCount)
      : 0;

  function recordShare() {
    sendFunnelEvent({ name: "daily_puzzle_share_clicked", number });
  }

  async function copyResult() {
    if (shareText === null) return;
    recordShare();
    try {
      await navigator.clipboard.writeText(shareText);
      setCopyStatus("結果をコピーしました。");
    } catch {
      setCopyStatus("結果をコピーできませんでした。");
    }
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyStatus(""), 1800);
  }

  return (
    <section className="grid gap-3 py-2 text-center" aria-labelledby="daily-results-heading">
      <h2
        ref={headingRef}
        id="daily-results-heading"
        tabIndex={-1}
        className="m-0 text-2xl font-bold outline-none"
      >
        {headline}
      </h2>
      <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0">
        {cells.map(({ id, label, mark, status }) => (
          <li
            key={id}
            className="flex items-center justify-center gap-1.5 rounded-control bg-surface-muted px-2 py-2 text-sm font-semibold"
          >
            {label}
            <span aria-label={status} role="img">
              {mark}
            </span>
          </li>
        ))}
      </ul>
      <dl className="m-0 grid grid-cols-3 gap-2" aria-busy={stats === null}>
        {[
          ["連続日数", stats ? `${stats.streak}日` : "…"],
          ["最長", stats ? `${stats.longestStreak}日` : "…"],
          ["クリア率", stats ? `${rate}%` : "…"],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="m-0 text-lg font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid justify-items-center gap-1">
        {shareText === null ? (
          <AppButton isDisabled>Xでフォロワーに自慢する</AppButton>
        ) : (
          <AppButtonLink
            appearance="primary"
            to={`https://x.com/intent/post?text=${encodeURIComponent(shareText)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={recordShare}
          >
            Xでフォロワーに自慢する
          </AppButtonLink>
        )}
        <AppButton
          appearance="secondary"
          isDisabled={shareText === null}
          onPress={() => void copyResult()}
        >
          結果をコピー
        </AppButton>
        <p role="status" className="m-0 min-h-5 text-xs text-muted">
          {copyStatus}
        </p>
        <AppButtonLink to={practicePath(game)} appearance="quiet">
          CPUと一局遊ぶ
        </AppButtonLink>
      </div>
    </section>
  );
}
