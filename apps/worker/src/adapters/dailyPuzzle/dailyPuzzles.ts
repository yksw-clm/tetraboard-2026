import {
  countDailyPuzzleStreak,
  countLongestDailyPuzzleStreak,
  dailyPuzzleDate,
  dailyPuzzleDayStartMs,
  dailyPuzzleGameIds,
} from "@tetraboard/daily-puzzle";
import type {
  DailyPuzzleImportInput,
  DailyPuzzleRecord,
  DailyPuzzleResponse,
  DailyPuzzleResultInput,
  DailyPuzzleStockResponse,
  GameId,
} from "@tetraboard/protocol";
import { accountNotDeletedSql } from "../../db/deletionGuard";

type Round = Pick<DailyPuzzleResponse, "number" | "date">;
type Puzzles = Pick<DailyPuzzleResponse, "number" | "date" | "puzzles">;
type PuzzleRow = Round & { game: GameId; puzzle_json: string };
const gamePlaceholders = dailyPuzzleGameIds.map(() => "?").join(", ");

export async function readDailyPuzzles(
  db: D1Database,
  today: string,
  number?: number,
): Promise<Puzzles | null> {
  const query =
    number === undefined
      ? db
          .prepare(
            `SELECT number, date, game, puzzle_json FROM daily_puzzles WHERE date=? AND game IN (${gamePlaceholders})`,
          )
          .bind(today, ...dailyPuzzleGameIds)
      : db
          .prepare(
            `SELECT number, date, game, puzzle_json FROM daily_puzzles WHERE number=? AND date<=? AND game IN (${gamePlaceholders})`,
          )
          .bind(number, today, ...dailyPuzzleGameIds);
  const { results } = await query.all<PuzzleRow>();
  const first = results[0];
  if (!first) return null;
  const byGame = new Map(results.map((row) => [row.game, row]));
  const puzzles = [];
  for (const game of dailyPuzzleGameIds) {
    const row = byGame.get(game);
    if (row?.number !== first.number || row.date !== first.date) return null;
    const puzzle: unknown = JSON.parse(row.puzzle_json);
    puzzles.push({ game, puzzle });
  }
  return { number: first.number, date: first.date, puzzles };
}

export async function readDailyShogiPuzzle(db: D1Database, today: string, number: number) {
  return db
    .prepare(
      "SELECT date, puzzle_json FROM daily_puzzles WHERE number=? AND game='shogi' AND date<=?",
    )
    .bind(number, today)
    .first<{ date: string; puzzle_json: string }>();
}

export function dailyPuzzleExists(db: D1Database, today: string, number: number, game: GameId) {
  return db
    .prepare("SELECT 1 FROM daily_puzzles WHERE number=? AND game=? AND date<=?")
    .bind(number, game, today)
    .first();
}

export async function readDailyPuzzleRecord(
  db: D1Database,
  accountId: string,
  today: string,
  number?: number,
): Promise<DailyPuzzleRecord> {
  const todayNumber = await db
    .prepare(
      `SELECT number FROM daily_puzzles WHERE date=? AND game IN (${gamePlaceholders}) LIMIT 1`,
    )
    .bind(today, ...dailyPuzzleGameIds)
    .first<number>("number");
  const yesterday = dailyPuzzleDate(dailyPuzzleDayStartMs(today) - 1);
  const yesterdayNumber =
    todayNumber === null
      ? await db
          .prepare(
            `SELECT number FROM daily_puzzles WHERE date=? AND game IN (${gamePlaceholders}) LIMIT 1`,
          )
          .bind(yesterday, ...dailyPuzzleGameIds)
          .first<number>("number")
      : null;
  const streakNumber = todayNumber ?? (yesterdayNumber === null ? null : yesterdayNumber + 1);

  const [resultRows, finishedRows, totals] = await db.batch([
    db
      .prepare(
        `SELECT game, result FROM daily_puzzle_results WHERE account_id=? AND number=? AND game IN (${gamePlaceholders})`,
      )
      .bind(accountId, number ?? todayNumber, ...dailyPuzzleGameIds),
    db
      .prepare(`SELECT number FROM daily_puzzle_results
          WHERE account_id=? AND on_day=1 AND game IN (${gamePlaceholders})
          GROUP BY number HAVING COUNT(*)=?`)
      .bind(accountId, ...dailyPuzzleGameIds, dailyPuzzleGameIds.length),
    db
      .prepare(`SELECT COUNT(*) AS finishedCount, COUNT(CASE WHEN result='cleared' THEN 1 END) AS clearedCount
          FROM daily_puzzle_results WHERE account_id=? AND game IN (${gamePlaceholders})`)
      .bind(accountId, ...dailyPuzzleGameIds),
  ]);
  const results = resultRows.results as DailyPuzzleResultInput[];
  const finished = new Set(
    (finishedRows.results as { number: number }[]).map(({ number }) => number),
  );
  const { clearedCount, finishedCount } = totals.results[0] as Pick<
    DailyPuzzleRecord,
    "clearedCount" | "finishedCount"
  >;
  const byGame = new Map(results.map((row) => [row.game, row]));
  return {
    results: dailyPuzzleGameIds.flatMap((game) => {
      const row = byGame.get(game);
      return row ? [row] : [];
    }),
    streak: streakNumber === null ? 0 : countDailyPuzzleStreak(finished, streakNumber),
    longestStreak: countLongestDailyPuzzleStreak(finished),
    clearedCount,
    finishedCount,
  };
}

export async function saveDailyPuzzleResults(
  db: D1Database,
  accountId: string,
  results: DailyPuzzleImportInput["results"],
  nowMs: number,
  today: string,
) {
  const scheduledResults = results.filter(({ game }) => dailyPuzzleGameIds.includes(game));
  if (scheduledResults.length === 0) return;
  // 最大600件を1つのJSON引数にまとめ、入力順で最初の結果を保存します。
  await db.batch([
    db
      .prepare(`
      WITH incoming AS (
        SELECT key, value->>'number' AS number, value->>'game' AS game,
          value->>'result' AS result, value->>'finishedAtMs' AS finished_at_ms
        FROM json_each(?2)
      ), eligible AS (
        SELECT incoming.*, unixepoch(p.date || 'T00:00:00+09:00') * 1000 AS day_start_ms
        FROM incoming JOIN daily_puzzles p USING (number, game)
        WHERE p.date<=?3 AND finished_at_ms<=?4
      )
      INSERT OR IGNORE INTO daily_puzzle_results
        (account_id, number, game, result, finished_at_ms, on_day)
      SELECT ?1, number, game, result, finished_at_ms, finished_at_ms < day_start_ms + 86400000
      FROM eligible
      WHERE finished_at_ms>=day_start_ms AND ${accountNotDeletedSql("?1")}
      ORDER BY key
    `)
      .bind(accountId, JSON.stringify(scheduledResults), today, nowMs),
  ]);
}

export async function readDailyPuzzleStock(
  env: Env,
  nowMs: number,
): Promise<DailyPuzzleStockResponse> {
  if (env.DAILY_PUZZLE_ENABLED !== "true") return { enabled: false };
  const stock =
    await env.APP_DB.prepare(`SELECT COUNT(DISTINCT date) AS remainingDays, MAX(date) AS lastDate
    FROM daily_puzzles WHERE date>?`)
      .bind(dailyPuzzleDate(nowMs))
      .first<{ remainingDays: number; lastDate: string | null }>();
  return {
    enabled: true,
    remainingDays: stock?.remainingDays ?? 0,
    lastDate: stock?.lastDate ?? null,
  };
}
