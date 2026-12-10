import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { dailyPuzzleGameIds } from "@tetraboard/daily-puzzle";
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
  type StockSources,
} from "../scripts/dailyPuzzleStockPlan";

const today = "2026-12-10";
const samples = {
  "four-reversi": fourReversiPuzzle,
  "four-shogi": fourShogiPuzzle,
  reversi: reversiPuzzle,
  shogi: shogiPuzzle,
  gomoku: gomokuPuzzle,
  "four-gomoku": fourGomokuPuzzle,
};

function makeSources(count = 15): StockSources {
  return Object.fromEntries(
    Object.entries(samples).map(([game, puzzle]) => [
      game,
      {
        file: `${game}.json`,
        puzzles: Array.from({ length: count }, (_, index) => ({
          ...puzzle,
          prompt: `問題 ${index + 1}`,
          initialState: { ...puzzle.initialState, stockTestIndex: index },
        })),
      },
    ]),
  );
}

function plan(overrides: Partial<Parameters<typeof planDailyPuzzleStock>[0]> = {}) {
  return planDailyPuzzleStock({
    latest: null,
    usedKeys: new Set(),
    sources: makeSources(),
    today,
    days: parseDailyPuzzleStockOptions(["--env", "local"]).days,
    startDate: today,
    ...overrides,
  });
}

test("選んだ問題が検査を通らなければゲーム・ファイル・問番号・理由を返す", () => {
  const sources = makeSources();
  sources.shogi = { file: "shogi.json", puzzles: [shogiPuzzle, { ...shogiPuzzle, solution: [] }] };
  expect(() => plan({ sources })).toThrow("shogi shogi.json の 2 問目: empty_solution");
});

test("使用済みや同じファイル内の重複を飛ばし、未使用の問題を先頭から使う", () => {
  const sources = makeSources();
  const initial = plan({ sources, days: 1 }).days[0]!;
  const usedKeys = new Set(initial.puzzles.map(({ key }) => key));
  sources.shogi = {
    file: "shogi.json",
    puzzles: [sources.shogi!.puzzles[0]!, sources.shogi!.puzzles[1]!, ...sources.shogi!.puzzles],
  };
  const { days } = plan({ sources, startDate: undefined, latest: initial, days: 3, usedKeys });
  expect(days.map(({ number, date }) => ({ number, date }))).toEqual([
    { number: 2, date: "2026-12-11" },
    { number: 3, date: "2026-12-12" },
  ]);
  const insertedKeys = days.flatMap(({ puzzles }) => puzzles.map(({ key }) => key));
  expect(insertedKeys.some((key) => usedKeys.has(key))).toBe(false);
  expect(days[0]!.puzzles.find(({ game }) => game === "shogi")?.json).toContain("問題 2");
});

test("不足するゲームを返し、配信中の4ゲームがそろう日まで計画する", () => {
  const sources = makeSources();
  sources.shogi = { file: "shogi.json", puzzles: [shogiPuzzle] };
  const { days, missingGames } = plan({ sources });
  expect(days).toHaveLength(1);
  expect(days[0]!.puzzles.map(({ game }) => game)).toEqual([...dailyPuzzleGameIds]);
  expect(missingGames).toEqual(["shogi"]);
});

test("開発用の見本は日をまたいで再利用できる", () => {
  const sources = makeSources();
  sources.reversi = { file: "samples", puzzles: [reversiPuzzle], sample: true };
  const firstDay = plan({ sources, days: 1 }).days[0]!;
  const usedKeys = new Set(firstDay.puzzles.map(({ key }) => key));
  const { days, missingGames } = plan({
    sources,
    startDate: undefined,
    latest: firstDay,
    usedKeys,
  });
  expect(missingGames).toEqual([]);
  expect(days).toHaveLength(13);
  const sampleKey = firstDay.puzzles.find(({ game }) => game === "reversi")!.key;
  expect(
    days.every(({ puzzles }) => puzzles.find(({ game }) => game === "reversi")?.key === sampleKey),
  ).toBe(true);
});

test("本番への見本投入は禁止する", () => {
  expect(() => parseDailyPuzzleStockOptions(["--env", "production", "--dev-samples"])).toThrow(
    "production に --dev-samples は指定できません。",
  );
});

test("開始日を指定できるのは空の表だけで、過去の日付からは始められない", () => {
  expect(() => plan({ startDate: undefined })).toThrow("初回は --start-date が必要です。");
  expect(() => plan({ latest: { number: 1, date: today } })).toThrow("すでに問題がある");
  expect(() => plan({ startDate: "2026-12-09" })).toThrow("過去の日付");
});

test("配信停止で抜けた2日を埋め、今日から13日後まで連番で計画する", () => {
  const { days, missingGames } = plan({
    latest: { number: 42, date: "2026-12-07" },
    sources: makeSources(16),
    startDate: undefined,
  });
  expect(missingGames).toEqual([]);
  expect(days.map(({ number, date }) => ({ number, date }))).toEqual(
    Array.from({ length: 16 }, (_, index) => ({
      number: 43 + index,
      date: `2026-12-${String(8 + index).padStart(2, "0")}`,
    })),
  );
});

test("既定では今日を含む14日分を計画する", () => {
  const { days, missingGames } = plan();
  expect(missingGames).toEqual([]);
  expect(days).toHaveLength(14);
  expect(days[0]).toMatchObject({ number: 1, date: today });
  expect(days.at(-1)).toMatchObject({ number: 14, date: "2026-12-23" });
});

test("生成したSQLは1文で4問を書き込み、引用符を含む問題を保つ", () => {
  const db = new Database(":memory:");
  try {
    db.exec(`CREATE TABLE daily_puzzles (
      number INTEGER, date TEXT, game TEXT, puzzle_json TEXT, puzzle_key TEXT, created_at_ms INTEGER,
      PRIMARY KEY (number, game)
    )`);
    const sources = makeSources();
    const puzzle = { ...shogiPuzzle, prompt: "What's the answer?" };
    sources.shogi = { file: "shogi.json", puzzles: [puzzle] };
    const { days } = plan({ sources, days: 1 });
    const statements = dailyPuzzleStockSql(days, 42);
    expect(statements).toHaveLength(1);
    db.exec(statements[0]!);
    expect(db.query("SELECT COUNT(*) AS count FROM daily_puzzles").get()).toEqual({ count: 4 });
    expect(
      db.query("SELECT puzzle_json, created_at_ms FROM daily_puzzles WHERE game='shogi'").get(),
    ).toEqual({ puzzle_json: JSON.stringify(puzzle), created_at_ms: 42 });
  } finally {
    db.close();
  }
});

test("問題文や解説とキー順だけが異なる問題は使用済みとして飛ばす", () => {
  const sources = makeSources();
  const first = plan({ sources, days: 1 }).days[0]!;
  const original = sources.shogi!.puzzles[0]!;
  const reordered = JSON.parse(JSON.stringify(original), (_key, value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).reverse());
  }) as typeof original;
  sources.shogi = {
    file: "shogi.json",
    puzzles: [
      { ...original, explanation: "別の解説", prompt: "別の問題文" },
      reordered,
      sources.shogi!.puzzles[1]!,
    ],
  };
  const result = plan({
    sources,
    latest: first,
    startDate: undefined,
    days: 2,
    usedKeys: new Set(first.puzzles.map(({ key }) => key)),
  });
  expect(result.days).toHaveLength(1);
  expect(result.days[0]!.puzzles.find(({ game }) => game === "shogi")?.json).toContain("問題 2");
});

test("複数日のSQLは日ごとに4行のINSERT文を返す", () => {
  const { days } = plan({ days: 2 });
  const statements = dailyPuzzleStockSql(days, 42);
  expect(statements).toHaveLength(2);
  for (const [index, statement] of statements.entries()) {
    expect(statement.match(/INSERT INTO/g)).toHaveLength(1);
    expect(statement.match(/\n  \(/g)).toHaveLength(4);
    expect(statement).toContain(days[index]!.date);
  }
});
