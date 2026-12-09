import type { DailyPuzzleRecord } from "@tetraboard/protocol/daily-puzzles";
import { isGameId } from "@tetraboard/protocol/games";
import {
  countDailyPuzzleStreak,
  countLongestDailyPuzzleStreak,
  dailyPuzzleDate,
  dailyPuzzleDayStartMs,
  dailyPuzzleGameIds,
} from "@tetraboard/daily-puzzle/schedule";
import type { DailyPuzzleGameId } from "@tetraboard/daily-puzzle";
import type { DailyPuzzleRound } from "./dailyPuzzleApi";

export const dailyPuzzleStorageKey = "tetraboard:daily-puzzle:v1";

export const dailyPuzzleTabs = [
  ["shogi", "将棋"],
  ["four-shogi", "四将"],
  ["reversi", "リバ"],
  ["four-reversi", "四リ"],
  ["gomoku", "五目"],
  ["four-gomoku", "四五"],
] as const satisfies readonly (readonly [DailyPuzzleGameId, string])[];

export const dailyPuzzleResultMarks = { cleared: "🟩", gave_up: "⬛" };
export const dailyPuzzleResultLabels = { cleared: "クリア", gave_up: "降参" };

type LocalResult = {
  result: "cleared" | "gave_up";
  finishedAtMs: number;
  sent?: true;
};

export type RoundProgress = {
  date: string;
  started: DailyPuzzleGameId[];
  results: Partial<Record<DailyPuzzleGameId, LocalResult>>;
  lastGame?: DailyPuzzleGameId;
};

export type LocalProgress = Partial<Record<number, RoundProgress>>;

export function readLocalProgress(): LocalProgress {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(dailyPuzzleStorageKey) ?? "{}");
    if (!isObject(stored)) return {};
    const progress: LocalProgress = {};
    for (const [key, round] of Object.entries(stored)) {
      const number = Number(key);
      if (!Number.isSafeInteger(number) || number < 1 || !isObject(round)) continue;
      const { date, started, results, lastGame } = round;
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const parsed: RoundProgress = {
        date,
        started: Array.isArray(started) ? started.filter(isGameId) : [],
        results: {},
        lastGame: isGameId(lastGame) ? lastGame : undefined,
      };
      for (const game of dailyPuzzleGameIds) {
        const entry = isObject(results) ? results[game] : undefined;
        if (!isObject(entry)) continue;
        const { result, finishedAtMs, sent } = entry;
        if (
          (result === "cleared" || result === "gave_up") &&
          typeof finishedAtMs === "number" &&
          Number.isSafeInteger(finishedAtMs) &&
          Math.abs(finishedAtMs) <= 8.64e15 - 86400000
        ) {
          parsed.results[game] = { result, finishedAtMs, sent: sent === true ? true : undefined };
        }
      }
      progress[number] = parsed;
    }
    return progress;
  } catch {
    return {};
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function writeLocalProgress(progress: LocalProgress) {
  try {
    localStorage.setItem(dailyPuzzleStorageKey, JSON.stringify(progress));
  } catch {
    // 保存できない端末では、表示中の画面で記録を持ちます。
  }
}

export function localDailyPuzzleRecord(
  progress: LocalProgress,
  round: DailyPuzzleRound,
  nowMs: number,
): DailyPuzzleRecord {
  const today = dailyPuzzleDate(nowMs);
  const todayNumber =
    round.number + (dailyPuzzleDayStartMs(today) - dailyPuzzleDayStartMs(round.date)) / 86400000;
  const fullDays = new Set<number>();
  let clearedCount = 0;
  let finishedCount = 0;
  for (const [number, saved] of Object.entries(progress)) {
    if (!saved) continue;
    const results = Object.values(saved.results);
    finishedCount += results.length;
    clearedCount += results.filter(({ result }) => result === "cleared").length;
    if (
      results.length === dailyPuzzleGameIds.length &&
      results.every(({ finishedAtMs }) => dailyPuzzleDate(finishedAtMs) === saved.date)
    ) {
      fullDays.add(Number(number));
    }
  }
  return {
    results: dailyPuzzleGameIds.flatMap((game) => {
      const entry = progress[round.number]?.results[game];
      return entry ? [{ game, result: entry.result }] : [];
    }),
    clearedCount,
    finishedCount,
    streak: countDailyPuzzleStreak(fullDays, todayNumber),
    longestStreak: countLongestDailyPuzzleStreak(fullDays),
  };
}

export function puzzleDateLabel(date: string) {
  return date.slice(5).split("-").map(Number).join("/");
}
