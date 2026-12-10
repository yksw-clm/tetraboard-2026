import { env } from "cloudflare:workers";
import { dailyPuzzleGameIds } from "@tetraboard/daily-puzzle/schedule";
import { localCpuMaxDurationMs, localCpuMaxMoveCount } from "@tetraboard/protocol/funnel-events";
import { gameCapacity, gameIds } from "@tetraboard/protocol/games";
import { expect, test, vi } from "vitest";
import worker from "../src/worker";

const browserId = "01234567-89ab-4cde-8fab-0123456789ab";
const room = "11111111-2222-4333-8444-555555555555";
const game = "reversi";
const practice = { game: "four-shogi", localMatchId: room, cpuLevel: 2 } as const;
const practiceStart = {
  ...practice,
  name: "local_cpu_match_started",
  entry: "top_button",
  mode: "singles",
  cpus: 3,
} as const;
const practiceEnd = {
  ...practice,
  name: "local_cpu_match_ended",
  moveCount: 24,
  durationMs: 75_000,
} as const;
const tournamentView = {
  name: "tournament_cta_viewed",
  tournamentId: 42,
  game: "four-shogi",
  placement: "practice_result",
  status: "upcoming",
  entryStatus: "unknown",
} as const;

function fixture() {
  const write = vi.fn((_point: AnalyticsEngineDataPoint) => {});
  const databaseRead = vi.fn(() => {
    throw new Error("funnel events must not read D1");
  });
  return {
    write,
    databaseRead,
    post(body: unknown, overrides: Record<string, string | null> = {}) {
      const headers = new Headers({
        Origin: env.APP_ORIGIN,
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 Chrome/130.0.0.0",
        Cookie: `tetraboard-2026.analytics=${browserId}; session=example`,
      });
      for (const [name, value] of Object.entries(overrides)) {
        if (value === null) headers.delete(name);
        else headers.set(name, value);
      }
      return worker.fetch(
        new Request("http://localhost:8787/api/funnel-events", {
          method: "POST",
          headers,
          body: typeof body === "string" ? body : JSON.stringify(body),
        }),
        {
          ...env,
          APP_DB: { prepare: databaseRead } as unknown as D1Database,
          USAGE_EVENTS: { writeDataPoint: write } as unknown as AnalyticsEngineDataset,
        },
        {} as ExecutionContext,
      );
    },
  };
}

test.each([
  [{ name: "page_viewed", page: "lobby", game }, ["lobby"], [], ""],
  [{ name: "page_viewed", page: "room", game: null }, ["room"], [], ""],
  [{ name: "entry_opened", intent: "quick", game }, ["quick"], [], ""],
  [{ name: "entry_submitted", intent: "join", game }, ["join"], [], ""],
  [
    { name: "room_created", intent: "create", game, roomInstanceId: room, cpus: 1 },
    ["create"],
    [1],
    room,
  ],
  [{ name: "room_joined", intent: "join", game, roomInstanceId: room }, ["join"], [], room],
  [
    { name: "entry_failed", intent: "join", game, reason: "room_full" },
    ["join", "room_full"],
    [],
    "",
  ],
  [practiceStart, ["top_button", "singles"], [2, 3], room],
  [tournamentView, ["practice_result", "upcoming", "unknown"], [], "42"],
  [
    {
      name: "tournament_cta_clicked",
      tournamentId: 43,
      game: "four-gomoku",
      placement: "room_result",
      status: "active",
      action: "join",
    },
    ["room_result", "active", "join"],
    [],
    "43",
  ],
  [
    { name: "tournament_entered", tournamentId: 44, game: "four-reversi", source: "detail" },
    ["detail"],
    [],
    "44",
  ],
  [{ name: "tutorial_started", game: "four-shogi", source: "auto" }, ["auto"], [], ""],
  [{ name: "tutorial_completed", game: "four-shogi", source: "button" }, ["button"], [], ""],
  [{ name: "daily_puzzle_opened", number: 12, source: "share" }, ["share"], [], "12"],
  [{ name: "daily_puzzle_opened", number: 12, source: "direct" }, ["direct"], [], "12"],
  ...dailyPuzzleGameIds.map(
    (game) => [{ name: "daily_puzzle_started", number: 12, game }, [], [], "12"] as const,
  ),
  [{ name: "daily_puzzle_completed", number: 12, clearedCount: 0 }, [], [0], "12"],
  [{ name: "daily_puzzle_completed", number: 12, clearedCount: 4 }, [], [4], "12"],
  [{ name: "daily_puzzle_share_clicked", number: 12 }, [], [], "12"],
  ...gameIds.map((game) => {
    const cpus = gameCapacity(game) - 1;
    return [
      { ...practiceStart, game, entry: "lobby", cpus },
      ["lobby", "singles"],
      [2, cpus],
      room,
    ] as const;
  }),
  ...gameIds
    .filter((game) => gameCapacity(game) === 4)
    .map(
      (game) =>
        [
          { ...practiceStart, game, entry: "lobby", mode: "doubles" },
          ["lobby", "doubles"],
          [2, 3],
          room,
        ] as const,
    ),
  ...gameIds.map(
    (game) =>
      [
        { ...practiceEnd, game, result: "completed", reason: "finished", rank: 1 },
        ["completed", "finished"],
        [2, 1, 24, 75_000],
        room,
      ] as const,
  ),
  [
    { ...practiceEnd, result: "completed", reason: "checkmate", rank: 3 },
    ["completed", "checkmate"],
    [2, 3, 24, 75_000],
    room,
  ],
  [
    { ...practiceEnd, result: "abandoned", reason: "left", rank: null },
    ["abandoned", "left"],
    [2, 0, 24, 75_000],
    room,
  ],
  [
    {
      ...practiceEnd,
      moveCount: localCpuMaxMoveCount,
      durationMs: localCpuMaxDurationMs,
      result: "completed",
      reason: "finished",
      rank: 1,
    },
    ["completed", "finished"],
    [2, 1, localCpuMaxMoveCount, localCpuMaxDurationMs],
    room,
  ],
] as const)("%j をブラウザIDだけで記録し、D1を読まない", async (body, details, doubles, id) => {
  const client = fixture();
  const response = await client.post(body);
  expect(response.status).toBe(204);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(client.write.mock.calls).toEqual([
    [
      {
        indexes: [body.name],
        blobs: [
          body.name,
          "0",
          "game" in body ? (body.game ?? "") : "",
          browserId,
          "",
          id,
          ...details,
        ],
        doubles,
      },
    ],
  ]);
  expect(client.databaseRead).not.toHaveBeenCalled();
});

test.each([
  ["不正なJSON", "{"],
  ["未知のイベント", { name: "visit_started", page: "lobby", game }],
  ["サーバーで記録するイベント", { name: "guest_created" }],
  ["未知の画面", { name: "page_viewed", page: "/rooms/12345", game }],
  ["自由入力の理由", { name: "entry_failed", intent: "join", game, reason: "満室でした" }],
  ["余分な項目", { name: "entry_opened", intent: "quick", game, accountId: "example" }],
  [
    "CPUの数が範囲外",
    { name: "room_created", intent: "quick", game, roomInstanceId: room, cpus: 4 },
  ],
  ["ルームIDがUUIDでない", { name: "room_joined", intent: "join", game, roomInstanceId: "12345" }],
  ["ローカル対局に指し手を追加", { ...practiceStart, moves: [] }],
  ["ローカル対局にアカウントIDを追加", { ...practiceStart, accountId: "example" }],
  ["ローカル対局のレベルが範囲外", { ...practiceStart, cpuLevel: 3 }],
  ["大会の対象外のゲーム", { ...tournamentView, game: "shogi" }],
  ["大会への導線の未知の置き場所", { ...tournamentView, placement: "lobby" }],
  ["大会への導線の結果確定", { ...tournamentView, status: "finalized" }],
  ["大会の表示にアカウントIDを追加", { ...tournamentView, accountId: "example" }],
  ["大会番号が文字列", { ...tournamentView, tournamentId: "42" }],
  ["大会番号が0", { ...tournamentView, tournamentId: 0 }],
  ["チュートリアルの不正な入口", { name: "tutorial_started", game: "four-shogi", source: "other" }],
  ["チュートリアルの不正なゲーム", { name: "tutorial_completed", game: "shogi", source: "button" }],
  ["デイリーパズルの回数が0", { name: "daily_puzzle_share_clicked", number: 0 }],
  ["デイリーパズルの回数に小数を指定", { name: "daily_puzzle_share_clicked", number: 1.5 }],
  [
    "デイリーパズルに未知の入口を指定",
    { name: "daily_puzzle_opened", number: 12, source: "lobby" },
  ],
  [
    "デイリーパズルに未知のゲームを指定",
    { name: "daily_puzzle_started", number: 12, game: "chess" },
  ],
  [
    "デイリーパズルのクリア数が上限超過",
    { name: "daily_puzzle_completed", number: 12, clearedCount: 5 },
  ],
  ...(["four-reversi", "four-gomoku"] as const).map(
    (game) =>
      [
        `デイリーパズルに配信対象外のゲーム ${game} を指定`,
        { name: "daily_puzzle_started", number: 12, game },
      ] as const,
  ),
  [
    "開催前の大会に参加",
    {
      name: "tournament_cta_clicked",
      tournamentId: 42,
      game: "four-shogi",
      placement: "general_lobby",
      status: "upcoming",
      action: "join",
    },
  ],
  [
    "大会エントリーの未知の入口",
    { name: "tournament_entered", tournamentId: 42, game: "four-shogi", source: "unknown" },
  ],
  ...gameIds.map(
    (game) =>
      [
        `${game} のローカル対局のCPU数が不一致`,
        { ...practiceStart, game, cpus: gameCapacity(game) === 4 ? 1 : 3 },
      ] as const,
  ),
  ...gameIds
    .filter((game) => gameCapacity(game) === 2)
    .map(
      (game) =>
        [
          `${game} のローカル対局でダブルスを指定`,
          { ...practiceStart, game, cpus: 1, mode: "doubles" },
        ] as const,
    ),
  [
    "ローカル対局の手数が上限を超えた",
    {
      ...practiceEnd,
      result: "completed",
      reason: "finished",
      rank: 1,
      moveCount: localCpuMaxMoveCount + 1,
    },
  ],
  [
    "ローカル対局の時間が上限を超えた",
    {
      ...practiceEnd,
      result: "completed",
      reason: "finished",
      rank: 1,
      durationMs: localCpuMaxDurationMs + 1,
    },
  ],
  [
    "未完了のローカル対局に順位を指定",
    { ...practiceEnd, result: "abandoned", reason: "left", rank: 1 },
  ],
  [
    "ローカル対局の完了と終了理由が矛盾",
    { ...practiceEnd, result: "completed", reason: "left", rank: 1 },
  ],
  ["本文の上限超過", JSON.stringify({ name: "entry_opened", intent: "quick", game }).padEnd(513)],
] as const)("%s は記録せず400を返す", async (_label, body) => {
  const client = fixture();
  expect((await client.post(body)).status).toBe(400);
  expect(client.write).not.toHaveBeenCalled();
});

test.each([
  ["Cookie", null],
  ["User-Agent", "curl/8.7.1"],
  ["User-Agent", "Mozilla/5.0 HeadlessChrome"],
] as const)("%s が %s の場合は記録せず204を返す", async (header, value) => {
  const client = fixture();
  const body = { name: "entry_opened", intent: "quick", game };
  expect((await client.post(body, { [header]: value })).status).toBe(204);
  expect(client.write).not.toHaveBeenCalled();
});

test("自サイトと一致しないOriginは403を返す", async () => {
  const client = fixture();
  const body = { name: "entry_opened", intent: "quick", game };
  expect((await client.post(body, { Origin: "https://example.org" })).status).toBe(403);
  expect(client.write).not.toHaveBeenCalled();
});
