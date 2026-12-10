import { expect, test } from "bun:test";
import { usagePageType } from "../src/funnelEvents";
import { funnelEventInputSchema } from "../src/funnelEventSchema";

const games = [
  ["four-reversi", 3],
  ["four-shogi", 3],
  ["reversi", 1],
  ["shogi", 1],
  ["gomoku", 1],
  ["four-gomoku", 3],
] as const;

test.each(games)("%s の開始イベントには CPU %i 人を受け付ける", (game, cpus) => {
  const start = {
    name: "local_cpu_match_started",
    game,
    localMatchId: "11111111-2222-4333-8444-555555555555",
    entry: "lobby",
    mode: "singles",
    cpuLevel: 1,
    cpus,
  } as const;
  expect(funnelEventInputSchema.parse(start)).toEqual(start);
  expect(funnelEventInputSchema.safeParse({ ...start, cpus: cpus === 3 ? 1 : 3 }).success).toBe(
    false,
  );
  expect(funnelEventInputSchema.safeParse({ ...start, cpus: 2 }).success).toBe(false);
  expect(funnelEventInputSchema.safeParse({ ...start, game: "all" }).success).toBe(false);
  const doubles = { ...start, mode: "doubles" } as const;
  if (cpus === 3) {
    expect(funnelEventInputSchema.parse(doubles)).toEqual(doubles);
  } else {
    expect(funnelEventInputSchema.safeParse(doubles).success).toBe(false);
  }
  expect(funnelEventInputSchema.safeParse({ ...doubles, cpus: cpus === 3 ? 1 : 3 }).success).toBe(
    false,
  );
});

test.each(games)("%s の練習対局 URL を practice に分類する", (game) => {
  expect(usagePageType(`/games/${game}/practice`)).toBe("practice");
  expect(usagePageType(`/games/${game}/practice/`)).toBe("practice");
  expect(usagePageType(`/games/${game}`)).toBe("lobby");
});

test("未知のゲームや練習対局の子パスは practice に分類しない", () => {
  expect(usagePageType("/games/unknown/practice")).toBe("lobby");
  expect(usagePageType("/games/shogi/practice/extra")).toBe("lobby");
});

test.each(games)("%s の完了イベントは参加人数を超える順位を拒否する", (game, cpus) => {
  const end = {
    name: "local_cpu_match_ended",
    game,
    localMatchId: "11111111-2222-4333-8444-555555555555",
    cpuLevel: 1,
    result: "completed",
    reason: "finished",
    moveCount: 10,
    durationMs: 1_000,
  } as const;
  const players = cpus + 1;
  expect(funnelEventInputSchema.parse({ ...end, rank: players })).toEqual({
    ...end,
    rank: players,
  });
  expect(funnelEventInputSchema.safeParse({ ...end, rank: players + 1 }).success).toBe(false);
});

test.each(["tutorial_started", "tutorial_completed"] as const)(
  "%s は四人将棋と入口を検証する",
  (name) => {
    for (const source of ["auto", "button"] as const) {
      const event = { name, game: "four-shogi", source } as const;
      expect(funnelEventInputSchema.parse(event)).toEqual(event);
      expect(funnelEventInputSchema.safeParse({ ...event, game: "shogi" }).success).toBe(false);
      expect(funnelEventInputSchema.safeParse({ ...event, source: "other" }).success).toBe(false);
    }
  },
);
