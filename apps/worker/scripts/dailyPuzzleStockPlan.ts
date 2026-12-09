import { createHash } from "node:crypto";
import {
  dailyPuzzleDate,
  dailyPuzzleDayStartMs,
  dailyPuzzleGameIds,
  validatePuzzle,
  type DailyPuzzle,
  type DailyPuzzleGameId,
} from "@tetraboard/daily-puzzle";

type StockEnvironment = "local" | "development" | "production";
type Round = { number: number; date: string };
type PuzzleSource = { file: string; puzzles: readonly DailyPuzzle[]; sample?: boolean };
type Candidate = { puzzle: DailyPuzzle; file: string; index: number; json: string; key: string };
type StockDay = Round & { puzzles: { game: DailyPuzzleGameId; json: string; key: string }[] };

export type StockSources = Partial<Record<DailyPuzzleGameId, PuzzleSource>>;
export type DailyPuzzleStockOptions = {
  env: StockEnvironment;
  days: number;
  startDate?: string;
  devSamples: boolean;
  dryRun: boolean;
};

const dayMs = 86_400_000;

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    );
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function parseDailyPuzzleStockOptions(args: string[]): DailyPuzzleStockOptions {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (const [index, arg] of args.entries()) {
    if (["--env", "--days", "--start-date"].includes(args[index - 1] ?? "")) continue;
    if (arg === "--dev-samples" || arg === "--dry-run") {
      flags.add(arg);
    } else if (["--env", "--days", "--start-date"].includes(arg)) {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`${arg} に値を指定してください。`);
      values.set(arg, value);
    } else {
      throw new Error(`不明な引数: ${arg}`);
    }
  }
  const env = values.get("--env");
  if (env !== "local" && env !== "development" && env !== "production")
    throw new Error("--env に local、development、production のどれかを指定してください。");
  const devSamples = flags.has("--dev-samples");
  if (env === "production" && devSamples)
    throw new Error("production に --dev-samples は指定できません。");
  const dayCount = values.get("--days") ?? "14";
  const days = Number(dayCount);
  if (!/^\d+$/.test(dayCount) || !Number.isSafeInteger(days) || days < 1)
    throw new Error("--days は1以上の整数です。");
  const startDate = values.get("--start-date");
  if (startDate !== undefined) {
    const startMs = dailyPuzzleDayStartMs(startDate);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !Number.isFinite(startMs) ||
      dailyPuzzleDate(startMs) !== startDate
    )
      throw new Error("--start-date は実在する日付を YYYY-MM-DD で指定してください。");
  }
  return { env, days, startDate, devSamples, dryRun: flags.has("--dry-run") };
}

function candidatePuzzles(
  source: PuzzleSource | undefined,
  usedKeys: ReadonlySet<string>,
): Candidate[] {
  if (!source) return [];
  const candidates: Candidate[] = [];
  const keys = source.sample ? new Set() : new Set(usedKeys);
  for (const [index, puzzle] of source.puzzles.entries()) {
    const json = JSON.stringify(puzzle);
    const { game, seat, initialState, solution } = puzzle;
    const canonical = canonicalJson({ game, seat, initialState, solution });
    const key = createHash("sha256").update(canonical).digest("hex");
    if (keys.has(key)) continue;
    keys.add(key);
    candidates.push({ puzzle, file: source.file, index, json, key });
  }
  return candidates;
}

function validateCandidate(game: DailyPuzzleGameId, candidate: Candidate) {
  let reason: string;
  try {
    if (candidate.puzzle.game !== game) throw new Error("ゲームが一致しません。");
    const validation = validatePuzzle(candidate.puzzle);
    if (validation.ok) return;
    reason = [validation.reason, ...validation.path].join(" ");
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  }
  throw new Error(`${game} ${candidate.file} の ${candidate.index + 1} 問目: ${reason}`);
}

export function planDailyPuzzleStock({
  latest,
  usedKeys,
  sources,
  today,
  days,
  startDate,
}: {
  latest: Round | null;
  usedKeys: ReadonlySet<string>;
  sources: StockSources;
  today: string;
  days: number;
  startDate?: string;
}): { days: StockDay[]; missingGames: DailyPuzzleGameId[] } {
  if (latest && startDate) throw new Error("すでに問題があるため --start-date は指定できません。");
  const firstDate = latest?.date ?? startDate;
  if (!firstDate) throw new Error("初回は --start-date が必要です。");
  if (latest && latest.date < today)
    throw new Error(`最後の回は ${latest.date} です。配信が止まっているため補充できません。`);
  if (startDate && startDate < today)
    throw new Error("過去の日付から配信を始めることはできません。");

  const startMs = dailyPuzzleDayStartMs(firstDate) + (latest ? dayMs : 0);
  const lastMs = dailyPuzzleDayStartMs(today) + (days - 1) * dayMs;
  const pools = dailyPuzzleGameIds.map((game) => ({
    game,
    sample: sources[game]?.sample,
    available: candidatePuzzles(sources[game], usedKeys),
  }));
  const planned: StockDay[] = [];
  for (let dateMs = startMs; dateMs <= lastMs; dateMs += dayMs) {
    const offset = planned.length;
    const candidates = pools.map(({ game, sample, available }) => ({
      game,
      candidate: available[sample ? 0 : offset],
    }));
    const missingGames = candidates.filter(({ candidate }) => !candidate).map(({ game }) => game);
    if (missingGames.length) return { days: planned, missingGames };
    const puzzles = candidates.flatMap(({ game, candidate }) => {
      if (!candidate) return [];
      validateCandidate(game, candidate);
      return [{ game, json: candidate.json, key: candidate.key }];
    });
    planned.push({
      number: (latest?.number ?? 0) + offset + 1,
      date: dailyPuzzleDate(dateMs),
      puzzles,
    });
  }
  return { days: planned, missingGames: [] };
}

function sqlString(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

export function dailyPuzzleStockSql(days: readonly StockDay[], createdAtMs: number) {
  return days.map(({ number, date, puzzles }) => {
    const rows = puzzles.map(
      ({ game, json, key }) =>
        `  (${number}, ${sqlString(date)}, ${sqlString(game)}, ${sqlString(json)}, ${sqlString(key)}, ${createdAtMs})`,
    );
    return `INSERT INTO daily_puzzles (number, date, game, puzzle_json, puzzle_key, created_at_ms) VALUES\n${rows.join(",\n")};`;
  });
}
