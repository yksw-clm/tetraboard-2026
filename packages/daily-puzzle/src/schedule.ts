import type { DailyPuzzleGameId } from "./types";

export const dailyPuzzleGameIds = [
  "four-reversi",
  "four-shogi",
  "reversi",
  "shogi",
  "gomoku",
  "four-gomoku",
] as const satisfies readonly DailyPuzzleGameId[];

const allGamesIncluded: Exclude<
  DailyPuzzleGameId,
  (typeof dailyPuzzleGameIds)[number]
> extends never
  ? true
  : never = true;
void allGamesIncluded;

const japanOffsetMs = 9 * 60 * 60 * 1000;

export function dailyPuzzleDate(nowMs: number): string {
  return new Date(nowMs + japanOffsetMs).toISOString().slice(0, 10);
}

export function dailyPuzzleDayStartMs(date: string): number {
  return Date.parse(`${date}T00:00:00+09:00`);
}

export function countDailyPuzzleStreak(finishedNumbers: ReadonlySet<number>, todayNumber: number) {
  let number = finishedNumbers.has(todayNumber) ? todayNumber : todayNumber - 1;
  let streak = 0;
  for (; number >= 1 && finishedNumbers.has(number); number--) streak++;
  return streak;
}
