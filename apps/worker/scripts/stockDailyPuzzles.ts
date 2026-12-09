import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dailyPuzzleDate, dailyPuzzleGameIds, type DailyPuzzle } from "@tetraboard/daily-puzzle";
import {
  fourGomokuPuzzle,
  fourReversiPuzzle,
  fourShogiPuzzle,
  gomokuPuzzle,
  reversiPuzzle,
  shogiPuzzle,
} from "@tetraboard/daily-puzzle/samples";
import {
  dailyPuzzleStockSql,
  parseDailyPuzzleStockOptions,
  planDailyPuzzleStock,
  type DailyPuzzleStockOptions,
  type StockSources,
} from "./dailyPuzzleStockPlan";

const workerDir = fileURLToPath(new URL("../", import.meta.url));
const puzzleDir = new URL("../../../packages/daily-puzzle/puzzles/", import.meta.url);
const samples = {
  "four-reversi": fourReversiPuzzle,
  "four-shogi": fourShogiPuzzle,
  reversi: reversiPuzzle,
  shogi: shogiPuzzle,
  gomoku: gomokuPuzzle,
  "four-gomoku": fourGomokuPuzzle,
};
type Round = { number: number; date: string };

function wrangler(env: DailyPuzzleStockOptions["env"], ...args: string[]) {
  const database =
    env === "local" ? ["tetraboard-lobby-local", "--local"] : ["APP_DB", "--env", env, "--remote"];
  const result = spawnSync(
    join(workerDir, "node_modules/.bin/wrangler"),
    ["d1", "execute", ...database, ...args],
    {
      cwd: workerDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      maxBuffer: 50_000_000,
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`wrangler d1 execute に失敗しました。\n${result.stdout}`);
  return result.stdout;
}

function readStock(env: DailyPuzzleStockOptions["env"], today: string) {
  const json = wrangler(
    env,
    "--json",
    "--command",
    "SELECT number, date FROM daily_puzzles ORDER BY date DESC LIMIT 1;" +
      "SELECT DISTINCT puzzle_key FROM daily_puzzles;" +
      `SELECT COUNT(DISTINCT date) AS remainingDays FROM daily_puzzles WHERE date > '${today}';`,
  );
  const [latest, keys, stock] = JSON.parse(json) as [
    { results: Round[] },
    { results: { puzzle_key: string }[] },
    { results: [{ remainingDays: number }] },
  ];
  return {
    latest: latest.results[0] ?? null,
    usedKeys: new Set(keys.results.map(({ puzzle_key }) => puzzle_key)),
    remainingDays: stock.results[0].remainingDays,
  };
}

async function readSources(devSamples: boolean): Promise<StockSources> {
  const sources: StockSources = {};
  for (const game of dailyPuzzleGameIds) {
    const file = fileURLToPath(new URL(`${game}.json`, puzzleDir));
    try {
      const puzzles: unknown = JSON.parse(await readFile(file, "utf8"));
      if (!Array.isArray(puzzles)) throw new Error("問題の配列が必要です。");
      sources[game] = { file, puzzles: puzzles as DailyPuzzle[] };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        throw new Error(`${game} ${file}: ${String(error)}`);
      if (devSamples)
        sources[game] = {
          file: "@tetraboard/daily-puzzle/samples",
          puzzles: [samples[game]],
          sample: true,
        };
    }
  }
  return sources;
}

async function main() {
  const options = parseDailyPuzzleStockOptions(process.argv.slice(2).filter((arg) => arg !== "--"));
  if (options.env === "development") await import("../../../scripts/verifyDevelopmentConfig");
  const nowMs = Date.now();
  const today = dailyPuzzleDate(nowMs);
  const stock = readStock(options.env, today);
  const sources = await readSources(options.devSamples);
  const { days, missingGames } = planDailyPuzzleStock({ ...options, ...stock, sources, today });
  if (days.length) {
    const statements = dailyPuzzleStockSql(days, nowMs);
    if (options.dryRun) {
      for (const day of days) console.log(`#${day.number} ${day.date}`);
      console.log(statements.join("\n"));
    } else {
      for (const [index, day] of days.entries()) {
        try {
          console.log(wrangler(options.env, "--command", statements[index]!));
          console.log(`補充しました: #${day.number} ${day.date}`);
        } catch (error) {
          const completed =
            days
              .slice(0, index)
              .map((item) => `#${item.number} ${item.date}`)
              .join(", ") || "なし";
          throw new Error(
            `補充済み: ${completed}\n補充失敗: #${day.number} ${day.date}\n${String(error)}`,
          );
        }
      }
    }
  }
  if (missingGames.length) console.log(`問題が足りないゲーム: ${missingGames.join(", ")}`);
  const lastDate = days.at(-1)?.date ?? stock.latest?.date ?? "なし";
  const remainingDays = stock.remainingDays + days.filter(({ date }) => date > today).length;
  const filledDays = days.filter(({ date }) => date < today).length;
  const action = options.dryRun ? "補充予定" : "補充";
  const summary = `${action} ${days.length} 日分、最後の日付 ${lastDate}、残り ${remainingDays} 日`;
  const filledSummary = filledDays
    ? `、抜けていた日を ${filledDays} 日${options.dryRun ? "埋める予定" : "埋めた"}`
    : "";
  console.log(summary + filledSummary);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
