import { expect, test } from "vitest";
import { readEventKpi } from "../src/kpi/events";
import {
  fakeEventRows,
  fixedUsageQuery,
  funnelEventRows,
  localEnd,
  localStart,
} from "./kpiFixtures";

const period = { from: "1981-01-01", to: "1981-01-31" };
const now = Date.parse("1981-02-10T12:00:00+09:00");
const read = (rows: ReturnType<typeof fakeEventRows>) =>
  readEventKpi(fixedUsageQuery(rows), "tetraboard_usage_events_local", period, now);

test("最初の1局までの段階を足しても、ローカルCPU対局を集計する指標だけが変わる", async () => {
  const before = await read(fakeEventRows());
  expect(before.visitingBrowsers).toBeGreaterThan(0);
  expect(before.matchStartRate.numerator).toBeGreaterThan(0);
  const after = await read([...fakeEventRows(), ...funnelEventRows()]);
  expect(after.matchStartRateIncludingLocalCpu).toEqual({ numerator: 2, denominator: 2, rate: 1 });
  expect(after.localCpuMatches?.daily[1]?.breakdown).toEqual([
    {
      game: "four-shogi",
      mode: "singles",
      entry: "top_button",
      cpuLevel: 1,
      started: 2,
      completed: 2,
    },
  ]);
  expect(after).toEqual({
    ...before,
    matchStartRateIncludingLocalCpu: after.matchStartRateIncludingLocalCpu,
    localCpuMatches: after.localCpuMatches,
  });
});

test("同じ日・入口・CPUレベルの練習対局をゲーム別・モード別に集計する", async () => {
  const result = await read([
    { ...localStart("other", "shogi-match", undefined, true), blob3: "shogi", blob7: "lobby" },
    { ...localStart("other", "four-shogi-singles", undefined, true), blob7: "lobby" },
    {
      ...localStart("other", "four-shogi-doubles", undefined, true),
      blob7: "lobby",
      blob8: "doubles",
    },
    localEnd("other", "four-shogi-doubles", 20, 2),
  ]);
  expect(result.localCpuMatches?.daily[1]?.breakdown).toEqual([
    { game: "shogi", mode: "singles", entry: "lobby", cpuLevel: 2, started: 1, completed: 0 },
    { game: "four-shogi", mode: "singles", entry: "lobby", cpuLevel: 2, started: 1, completed: 0 },
    { game: "four-shogi", mode: "doubles", entry: "lobby", cpuLevel: 2, started: 1, completed: 1 },
  ]);
});

test("ローカルCPU対局は期間内の開始と期間終了後の完了を、開始日の集計へ入れる", async () => {
  const events = funnelEventRows()
    .filter(({ blob1, blob2 }) => String(blob1).startsWith("local_cpu_match_") && blob2 === "0")
    .map((row) => ({
      ...row,
      timestamp:
        row.blob1 === "local_cpu_match_started"
          ? "1981-01-31T14:59:59.999Z"
          : "1981-01-31T15:00:00.000Z",
    }));
  const result = await read(events);
  expect(result.localCpuMatches?.daily.at(-1)).toEqual({
    date: "1981-01-31",
    breakdown: [
      {
        game: "four-shogi",
        mode: "singles",
        entry: "top_button",
        cpuLevel: 1,
        started: 2,
        completed: 2,
      },
    ],
  });
  expect(result.localCpuMatches?.daily[0]?.breakdown).toEqual([]);
});

test("テストの判定の問い合わせは、段階のイベントをすべて除く", async () => {
  const sql: string[] = [];
  await readEventKpi(
    {
      async rows(query) {
        sql.push(query);
        return [];
      },
    },
    "tetraboard_usage_events_local",
    period,
    now,
  );
  const tests = sql.find((query) => query.includes("blob2 = '1'"));
  const excluded = [
    "page_viewed",
    "entry_opened",
    "entry_submitted",
    "room_created",
    "room_joined",
    "entry_failed",
    "guest_created",
    "room_closed_unstarted",
    "local_cpu_match_started",
    "local_cpu_match_ended",
    "tournament_cta_viewed",
    "tournament_cta_clicked",
    "tournament_entered",
    "tutorial_started",
    "tutorial_completed",
    "daily_puzzle_opened",
    "daily_puzzle_started",
    "daily_puzzle_completed",
    "daily_puzzle_share_clicked",
  ];
  expect(tests).toContain(`blob1 NOT IN (${excluded.map((name) => `'${name}'`).join(", ")})`);
});
