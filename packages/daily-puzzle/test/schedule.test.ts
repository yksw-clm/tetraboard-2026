import { expect, test } from "bun:test";
import {
  countDailyPuzzleStreak,
  countLongestDailyPuzzleStreak,
  dailyPuzzleDate,
  dailyPuzzleDayStartMs,
  dailyPuzzleGameIds,
} from "../src";

test("配信するゲームは将棋、四人将棋、リバーシ、五目並べの順", () => {
  expect(dailyPuzzleGameIds).toEqual(["shogi", "four-shogi", "reversi", "gomoku"]);
});

test("日本時間の0時で日付が変わる", () => {
  const midnight = Date.parse("2026-12-10T15:00:00.000Z");
  expect(dailyPuzzleDate(midnight - 1)).toBe("2026-12-10");
  expect(dailyPuzzleDate(midnight)).toBe("2026-12-11");
  expect(dailyPuzzleDayStartMs("2026-12-11")).toBe(midnight);
});

test("今日か昨日から、終えていない回に達するまでさかのぼる", () => {
  expect(countDailyPuzzleStreak(new Set([1, 3, 4, 5]), 5)).toBe(3);
  expect(countDailyPuzzleStreak(new Set([1, 3, 4]), 5)).toBe(2);
  expect(countDailyPuzzleStreak(new Set([1, 3]), 5)).toBe(0);
  expect(countDailyPuzzleStreak(new Set(), 1)).toBe(0);
});

test("最長は並び順にかかわらず、途切れずに終えた回の最大数", () => {
  expect(countLongestDailyPuzzleStreak(new Set([8, 4, 3, 1, 5, 9]))).toBe(3);
  expect(countLongestDailyPuzzleStreak(new Set([5]))).toBe(1);
  expect(countLongestDailyPuzzleStreak(new Set())).toBe(0);
});
