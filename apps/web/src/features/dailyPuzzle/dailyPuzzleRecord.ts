import type { DailyPuzzleImportInput, DailyPuzzleRecord } from "@tetraboard/protocol/daily-puzzles";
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

const dailyPuzzleShortNames: Record<DailyPuzzleGameId, string> = {
  shogi: "将棋",
  "four-shogi": "四将",
  reversi: "リバ",
  "four-reversi": "四リ",
  gomoku: "五目",
  "four-gomoku": "四五",
};
export const dailyPuzzleTabs = dailyPuzzleGameIds.map(
  (game) => [game, dailyPuzzleShortNames[game]] as const,
);
export const dailyPuzzleGridColumns = `repeat(${dailyPuzzleTabs.length}, minmax(0, 1fr))`;

export const dailyPuzzleResultMarks = { cleared: "🟩", gave_up: "⬛" };
export const dailyPuzzleResultLabels = { cleared: "クリア", gave_up: "降参" };

export type LocalResult = {
  result: "cleared" | "gave_up";
  finishedAtMs: number;
  sentTo?: string | true;
  claimedBy?: string;
};

type GameResults = Partial<Record<DailyPuzzleGameId, LocalResult>>;

export type RoundProgress = {
  date: string;
  started: DailyPuzzleGameId[];
  results: GameResults;
  accountResults?: Record<string, GameResults>;
  lastGame?: DailyPuzzleGameId;
};

export type LocalProgress = Partial<Record<number, RoundProgress>>;

export type PendingResult = {
  input: DailyPuzzleImportInput["results"][number];
  owner: string | null;
};

export function pendingResults(progress: LocalProgress, account: string): PendingResult[] {
  const pending: PendingResult[] = [];
  for (const [number, day] of Object.entries(progress)) {
    if (!day) continue;
    const sources = [
      [null, day.results],
      [account, day.accountResults?.[account]],
    ] as const;
    for (const [owner, results] of sources) {
      for (const [game] of dailyPuzzleTabs) {
        const entry = results?.[game];
        if (entry && !entry.sentTo && (!entry.claimedBy || entry.claimedBy === account)) {
          const { result, finishedAtMs } = entry;
          pending.push({ owner, input: { number: Number(number), game, result, finishedAtMs } });
        }
      }
    }
  }
  return pending.sort((left, right) => left.input.finishedAtMs - right.input.finishedAtMs);
}

export function readLocalProgress(): LocalProgress {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(dailyPuzzleStorageKey) ?? "{}");
    if (!isObject(stored)) return {};
    const progress: LocalProgress = {};
    for (const [key, round] of Object.entries(stored)) {
      const number = Number(key);
      if (!Number.isSafeInteger(number) || number < 1 || !isObject(round)) continue;
      const { date, started, results, lastGame, accountResults } = round;
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const parsed: RoundProgress = {
        date,
        started: Array.isArray(started) ? started.filter(isGameId) : [],
        results: parseGameResults(results),
        lastGame: isGameId(lastGame) ? lastGame : undefined,
      };
      if (isObject(accountResults)) {
        parsed.accountResults = Object.fromEntries(
          Object.entries(accountResults).map(([account, games]) => [
            account,
            parseGameResults(games),
          ]),
        );
      }
      progress[number] = parsed;
    }
    return progress;
  } catch {
    return {};
  }
}

function parseGameResults(value: unknown): GameResults {
  const results: GameResults = {};
  if (!isObject(value)) return results;
  for (const [game, entry] of Object.entries(value)) {
    if (!isGameId(game) || !isObject(entry)) continue;
    const { result, finishedAtMs, sent, sentTo, claimedBy } = entry;
    if (
      (result === "cleared" || result === "gave_up") &&
      typeof finishedAtMs === "number" &&
      Number.isSafeInteger(finishedAtMs) &&
      Math.abs(finishedAtMs) <= 8.64e15 - 86400000
    ) {
      results[game] = {
        result,
        finishedAtMs,
        sentTo:
          typeof sentTo === "string" ? sentTo : sentTo === true || sent === true ? true : undefined,
        claimedBy: typeof claimedBy === "string" ? claimedBy : undefined,
      };
    }
  }
  return results;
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

export function roundResults(day: RoundProgress, account: string | null, includeSent: boolean) {
  const results: GameResults = {};
  for (const game of dailyPuzzleGameIds) {
    const device = day.results[game];
    if (account === null) {
      if (device) results[game] = device;
      continue;
    }
    const owned = day.accountResults?.[account]?.[game];
    const eligible = (entry: LocalResult | undefined) =>
      entry &&
      (entry.sentTo
        ? includeSent && entry.sentTo === account
        : !entry.claimedBy || entry.claimedBy === account);
    const first = eligible(device) ? device : undefined;
    const second = eligible(owned) ? owned : undefined;
    const entry =
      first && second
        ? first.finishedAtMs <= second.finishedAtMs
          ? first
          : second
        : (first ?? second);
    if (entry) results[game] = entry;
  }
  return results;
}

export function localDailyPuzzleRecord(
  progress: LocalProgress,
  round: DailyPuzzleRound,
  nowMs: number,
  account: string | null,
): DailyPuzzleRecord {
  const today = dailyPuzzleDate(nowMs);
  const todayNumber =
    round.number + (dailyPuzzleDayStartMs(today) - dailyPuzzleDayStartMs(round.date)) / 86400000;
  const fullDays = new Set<number>();
  let clearedCount = 0;
  let finishedCount = 0;
  for (const [number, saved] of Object.entries(progress)) {
    if (!saved) continue;
    const results = Object.values(roundResults(saved, account, true));
    finishedCount += results.length;
    clearedCount += results.filter(({ result }) => result === "cleared").length;
    if (
      results.length === dailyPuzzleGameIds.length &&
      results.every(({ finishedAtMs }) => dailyPuzzleDate(finishedAtMs) === saved.date)
    ) {
      fullDays.add(Number(number));
    }
  }
  const viewed = progress[round.number];
  return {
    results: viewed
      ? Object.entries(roundResults(viewed, account, true)).map(([game, entry]) => ({
          game: game as DailyPuzzleGameId,
          result: entry.result,
        }))
      : [],
    clearedCount,
    finishedCount,
    streak: countDailyPuzzleStreak(fullDays, todayNumber),
    longestStreak: countLongestDailyPuzzleStreak(fullDays),
  };
}

export function puzzleDateLabel(date: string) {
  return date.slice(5).split("-").map(Number).join("/");
}

export function shownDailyPuzzleResults(
  day: RoundProgress,
  account: string | null,
  server: DailyPuzzleRecord | null,
) {
  const local = roundResults(day, account, false);
  const results: Partial<Record<DailyPuzzleGameId, "cleared" | "gave_up">> = {};
  for (const [game] of dailyPuzzleTabs) {
    const result =
      server?.results.find((entry) => entry.game === game)?.result ?? local[game]?.result;
    if (result) results[game] = result;
  }
  return results;
}
