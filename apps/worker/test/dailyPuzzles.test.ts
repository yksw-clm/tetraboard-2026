import { env } from "cloudflare:workers";
import { dailyPuzzleDayStartMs, dailyPuzzleGameIds } from "@tetraboard/daily-puzzle";
import {
  fourGomokuPuzzle,
  fourReversiPuzzle,
  fourShogiPuzzle,
  gomokuPuzzle,
  reversiPuzzle,
  shogiPuzzle,
} from "@tetraboard/daily-puzzle/samples";
import {
  gameIds,
  dailyPuzzleResponseSchema,
  type DailyPuzzleImportInput,
} from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/privacy";
import { beforeEach, expect, test } from "vitest";
import { saveDailyPuzzleResults } from "../src/adapters/dailyPuzzle/dailyPuzzles";
import worker from "../src/worker";
import { accountFixture, adminAccountFixture, origin } from "./accountFixtures";
import { fixTestTime } from "./fixedTimeFixture";

const db = env.APP_DB;
const today = "2026-12-10";
const tomorrow = "2026-12-11";
const now = Date.parse("2026-12-10T14:59:00Z");
const midnight = Date.parse("2026-12-10T15:00:00Z");
const unscheduledGames = ["four-reversi", "four-gomoku"] as const;
const puzzleByGame = {
  "four-reversi": fourReversiPuzzle,
  "four-shogi": fourShogiPuzzle,
  reversi: reversiPuzzle,
  shogi: shogiPuzzle,
  gomoku: gomokuPuzzle,
  "four-gomoku": fourGomokuPuzzle,
};
const cleared = { game: "shogi", result: "cleared" } as const;
const gaveUp = { game: "shogi", result: "gave_up" } as const;

function request(
  path: string,
  init?: RequestInit,
  bindings: Env = { ...env, DAILY_PUZZLE_ENABLED: "true" },
) {
  return worker.fetch(new Request(`${origin}/api${path}`, init), bindings, {} as ExecutionContext);
}

function post(body: unknown, headers?: HeadersInit): RequestInit {
  const sent = new Headers({ Origin: origin, "Content-Type": "application/json" });
  new Headers(headers).forEach((value, name) => sent.set(name, value));
  return { method: "POST", headers: sent, body: JSON.stringify(body) };
}

function submission(
  number: number,
  finishedAtMs: number,
  game = cleared.game as (typeof gameIds)[number],
) {
  return { number, finishedAtMs, game, result: "cleared" } as const;
}

function allGames(number: number, date: string): DailyPuzzleImportInput["results"] {
  return dailyPuzzleGameIds.map((game) => ({
    ...submission(number, dailyPuzzleDayStartMs(date), game),
    result: "gave_up",
  }));
}

async function seedRound(
  number: number,
  date: string,
  games: readonly (typeof gameIds)[number][] = dailyPuzzleGameIds,
) {
  await db.batch(
    [...games]
      .reverse()
      .map((game) =>
        db
          .prepare("INSERT INTO daily_puzzles VALUES (?,?,?,?,?,?)")
          .bind(number, date, game, JSON.stringify(puzzleByGame[game]), game, now),
      ),
  );
}

async function savedResults(accountId: string) {
  const { results } = await db
    .prepare(`SELECT number, game, result, finished_at_ms, on_day
    FROM daily_puzzle_results WHERE account_id=? ORDER BY number, game`)
    .bind(accountId)
    .all();
  return results;
}

beforeEach(async () => {
  await db.batch([
    db.prepare("DELETE FROM daily_puzzle_results"),
    db.prepare("DELETE FROM daily_puzzles"),
  ]);
});

test("日本時間の23:59と0:00で今日の回が切り替わり、配信中の4問だけが配信順で返る", async () => {
  const clock = fixTestTime(now);
  await seedRound(1, today, gameIds);
  await seedRound(2, tomorrow);
  for (const [time, number, date] of [
    [now, 1, today],
    [midnight, 2, tomorrow],
  ] as const) {
    clock.mockReturnValue(time);
    const response = await request("/daily-puzzles/today");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(dailyPuzzleResponseSchema.parse(await response.json())).toEqual({
      number,
      date,
      puzzles: (["shogi", "four-shogi", "reversi", "gomoku"] as const).map((game) => ({
        game,
        puzzle: puzzleByGame[game],
      })),
      record: null,
    });
  }
});

test("対象外の行があっても配信中の問題が欠けた回は404", async () => {
  fixTestTime(now);
  await seedRound(
    1,
    today,
    gameIds.filter((game) => game !== "shogi"),
  );
  expect((await request("/daily-puzzles/today")).status).toBe(404);
  expect((await request("/daily-puzzles/1")).status).toBe(404);
});

test("今日以前の回だけを回数で取得でき、未来・不正・欠番は404", async () => {
  fixTestTime(now);
  await seedRound(1, "2026-12-09");
  await seedRound(2, today);
  await seedRound(3, tomorrow);
  for (const number of [1, 2]) {
    const response = await request(`/daily-puzzles/${number}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ number });
  }
  for (const number of ["3", "9", "0", "1.5", "-1", "abc"]) {
    const response = await request(`/daily-puzzles/${number}`);
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("Not Found");
  }
});

test.each(["false", undefined])("設定が %s のときは4つの経路が404", async (enabled) => {
  fixTestTime(now);
  await seedRound(1, today);
  const { DAILY_PUZZLE_ENABLED: _enabled, ...withoutFlag } = env;
  const bindings = (
    enabled === undefined ? withoutFlag : { ...env, DAILY_PUZZLE_ENABLED: enabled }
  ) as Env;
  for (const [path, init] of [
    ["today", undefined],
    ["1", undefined],
    ["1/results", post(cleared)],
    ["results/import", post({ results: [submission(1, now)] })],
  ] as const) {
    const response = await request(`/daily-puzzles/${path}`, init, bindings);
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("Not Found");
  }
});

test("登録者だけが結果を読み書きでき、書き込みは正しいOriginを要求する", async () => {
  const account = await accountFixture();
  fixTestTime(now);
  await seedRound(1, today);
  const guest = await request(
    "/account/guest",
    post({ name: "パズルのゲスト" }, { "X-Legal-Consent": legalVersion }),
  );
  expect(guest.status).toBe(201);
  const cookie = guest.headers
    .getSetCookie()
    .find((value) => value.startsWith("tetraboard-2026.guest="))!
    .split(";")[0]!;
  for (const headers of [undefined, { Cookie: cookie }]) {
    const response = await request("/daily-puzzles/today", { headers });
    expect(await response.json()).toMatchObject({ record: null });
    expect((await request("/daily-puzzles/1/results", post(cleared, headers))).status).toBe(401);
    expect(
      (
        await request(
          "/daily-puzzles/results/import",
          post({ results: [submission(1, now)] }, headers),
        )
      ).status,
    ).toBe(401);
  }
  for (const [path, body] of [
    ["1/results", cleared],
    ["results/import", { results: [submission(1, now)] }],
  ] as const) {
    expect(
      (
        await request(
          `/daily-puzzles/${path}`,
          post(body, { ...account.headers, Origin: "https://example.test" }),
        )
      ).status,
    ).toBe(403);
  }
  const response = await request("/daily-puzzles/today", { headers: account.headers });
  expect(await response.json()).toMatchObject({
    record: { results: [], streak: 0, longestStreak: 0, clearedCount: 0, finishedCount: 0 },
  });
});

test("結果はサーバー時刻で記録され、再送・未来・欠番は保存済みの結果を変えない", async () => {
  const account = await accountFixture();
  fixTestTime(now);
  await seedRound(1, today);
  await seedRound(2, tomorrow);
  const response = await request("/daily-puzzles/1/results", post(cleared, account.headers));
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    results: [cleared],
    streak: 0,
    longestStreak: 0,
    clearedCount: 1,
    finishedCount: 1,
  });
  expect(
    await (await request("/daily-puzzles/1/results", post(gaveUp, account.headers))).json(),
  ).toEqual({ results: [cleared], streak: 0, longestStreak: 0, clearedCount: 1, finishedCount: 1 });
  for (const number of [2, 3])
    expect(
      (await request(`/daily-puzzles/${number}/results`, post(cleared, account.headers))).status,
    ).toBe(404);
  expect(await savedResults(account.id)).toEqual([
    { number: 1, ...cleared, finished_at_ms: now, on_day: 1 },
  ]);
});

test("引き継ぎは時刻と配信日を確かめ、保存済みと入力内の最初の結果を保つ", async () => {
  const account = await accountFixture();
  fixTestTime(now);
  const yesterday = "2026-12-09";
  await seedRound(1, yesterday);
  await seedRound(2, today);
  await seedRound(3, tomorrow);
  expect((await request("/daily-puzzles/2/results", post(gaveUp, account.headers))).status).toBe(
    200,
  );
  const response = await request(
    "/daily-puzzles/results/import",
    post(
      {
        results: [
          submission(1, dailyPuzzleDayStartMs(yesterday) - 1, "reversi"),
          submission(2, now + 1, "gomoku"),
          submission(3, now),
          submission(4, now),
          submission(2, now),
          submission(1, now),
          submission(2, dailyPuzzleDayStartMs(today), "reversi"),
          { ...submission(2, now, "reversi"), result: "gave_up" },
        ],
      },
      account.headers,
    ),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    record: {
      results: [gaveUp, { game: "reversi", result: "cleared" }],
      streak: 0,
      longestStreak: 0,
      clearedCount: 2,
      finishedCount: 3,
    },
  });
  expect(await savedResults(account.id)).toEqual([
    { number: 1, ...cleared, finished_at_ms: now, on_day: 0 },
    {
      number: 2,
      game: "reversi",
      result: "cleared",
      finished_at_ms: dailyPuzzleDayStartMs(today),
      on_day: 1,
    },
    { number: 2, ...gaveUp, finished_at_ms: now, on_day: 1 },
  ]);
});

test("配信対象外の結果は問題の行があっても個別送信では404になり、引き継ぎでも保存されない", async () => {
  const account = await accountFixture();
  fixTestTime(now);
  await seedRound(1, today, gameIds);
  for (const game of unscheduledGames) {
    const response = await request(
      "/daily-puzzles/1/results",
      post({ ...cleared, game }, account.headers),
    );
    expect(response.status).toBe(404);
  }
  const response = await request(
    "/daily-puzzles/results/import",
    post(
      {
        results: [...unscheduledGames.map((game) => submission(1, now, game)), submission(1, now)],
      },
      account.headers,
    ),
  );
  expect(response.status).toBe(200);
  expect(await savedResults(account.id)).toEqual([
    { number: 1, ...cleared, finished_at_ms: now, on_day: 1 },
  ]);
});

test("引き継ぎは600件まで受け付ける", async () => {
  const account = await accountFixture();
  fixTestTime(now);
  await seedRound(1, today);
  for (const [length, status] of [
    [0, 400],
    [601, 400],
    [600, 200],
  ] as const) {
    const results = Array.from({ length }, () => submission(1, now));
    const response = await request(
      "/daily-puzzles/results/import",
      post({ results }, account.headers),
    );
    expect(response.status).toBe(status);
    if (status === 400) expect(await savedResults(account.id)).toEqual([]);
  }
  expect(await savedResults(account.id)).toHaveLength(1);
});

test("連続日数と最長は配信中の4問を当日完了した回だけを数える", async () => {
  const account = await accountFixture();
  const clock = fixTestTime(now);
  const dates = ["2026-12-07", "2026-12-08", "2026-12-09", today, tomorrow];
  for (const [index, date] of dates.entries()) await seedRound(index + 1, date, gameIds);
  await db.batch(
    (
      [
        [2, "four-reversi"],
        [3, "four-reversi"],
        [3, "four-gomoku"],
        [4, "four-reversi"],
        [4, "four-gomoku"],
      ] as const
    ).map(([number, game]) =>
      db
        .prepare("INSERT INTO daily_puzzle_results VALUES (?, ?, ?, 'cleared', ?, 1)")
        .bind(account.id, number, game, dailyPuzzleDayStartMs(dates[number - 1]!)),
    ),
  );
  const importResults = async (results: DailyPuzzleImportInput["results"]) => {
    const response = await request(
      "/daily-puzzles/results/import",
      post({ results }, account.headers),
    );
    expect(response.status).toBe(200);
    return response.json();
  };
  const imported = await importResults([
    ...allGames(1, dates[0]!),
    ...allGames(2, dates[1]!).slice(1),
    ...allGames(3, dates[2]!),
  ]);
  expect(imported).toEqual({
    record: { results: [], streak: 1, longestStreak: 1, clearedCount: 0, finishedCount: 11 },
  });
  const late = { ...allGames(2, dates[1]!)[0]!, finishedAtMs: now };
  expect(await importResults([late, submission(4, now), ...allGames(4, today).slice(1)])).toEqual({
    record: {
      results: [
        cleared,
        ...allGames(4, today)
          .slice(1)
          .map(({ game, result }) => ({ game, result })),
      ],
      streak: 2,
      longestStreak: 2,
      clearedCount: 1,
      finishedCount: 16,
    },
  });
  expect(await savedResults(account.id)).toContainEqual({
    number: 2,
    game: late.game,
    result: late.result,
    finished_at_ms: now,
    on_day: 0,
  });
  clock.mockReturnValue(midnight);
  const stillActive = await request("/daily-puzzles/2", { headers: account.headers });
  expect(await stillActive.json()).toMatchObject({ record: { streak: 2 } });
  await db.prepare("DELETE FROM daily_puzzles WHERE number=5").run();
  expect((await request("/daily-puzzles/today")).status).toBe(404);
  expect(await importResults([submission(4, now)])).toEqual({
    record: { results: [], streak: 2, longestStreak: 2, clearedCount: 1, finishedCount: 16 },
  });
  expect(
    await (await request("/daily-puzzles/2", { headers: account.headers })).json(),
  ).toMatchObject({ record: { streak: 2 } });
  await db.prepare("DELETE FROM daily_puzzles WHERE number=4").run();
  expect(await importResults([submission(3, now)])).toEqual({
    record: { results: [], streak: 0, longestStreak: 2, clearedCount: 1, finishedCount: 16 },
  });
});

test.each([null, now])(
  "退会台帳があるアカウントには結果を INSERT しない (完了時刻 %s)",
  async (completedAtMs) => {
    await seedRound(1, today);
    const accountId = crypto.randomUUID();
    await db
      .prepare(
        "INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash,completed_at_ms) VALUES (?,?,?,?)",
      )
      .bind(accountId, now, crypto.randomUUID(), completedAtMs)
      .run();
    try {
      await saveDailyPuzzleResults(db, accountId, [submission(1, now)], now, today);
      expect(await savedResults(accountId)).toEqual([]);
    } finally {
      await db.prepare("DELETE FROM deleted_accounts WHERE id=?").bind(accountId).run();
    }
  },
);

test("管理者の残り日数は日本時間で今日より後の日数を数え、無効時は設定だけ返す", async () => {
  const account = await adminAccountFixture();
  const clock = fixTestTime(now);
  await seedRound(1, today);
  await seedRound(2, tomorrow);
  const bindings = {
    ...env,
    ADMIN_ACCOUNT_IDS: JSON.stringify([account.id]),
    DAILY_PUZZLE_ENABLED: "true",
  } as const;
  const path = "/admin/daily-puzzles/stock";
  expect((await request(path, undefined, bindings)).status).toBe(401);
  const init = { headers: account.headers };
  expect(await (await request(path, init, bindings)).json()).toEqual({
    enabled: true,
    remainingDays: 1,
    lastDate: tomorrow,
  });
  clock.mockReturnValue(midnight);
  expect(await (await request(path, init, bindings)).json()).toEqual({
    enabled: true,
    remainingDays: 0,
    lastDate: null,
  });
  expect(
    await (await request(path, init, { ...bindings, DAILY_PUZZLE_ENABLED: "false" })).json(),
  ).toEqual({ enabled: false });
});
