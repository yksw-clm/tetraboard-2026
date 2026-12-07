import { expect, test } from "vitest";
import { readEventKpi } from "../src/kpi/events";
import { fakeEventRows, fixedUsageQuery, funnelEventRows } from "./kpiFixtures";

const period = { from: "1981-01-01", to: "1981-01-31" };
const now = Date.parse("1981-02-10T12:00:00+09:00");
const read = (rows: ReturnType<typeof fakeEventRows>) =>
  readEventKpi(fixedUsageQuery(rows), "tetraboard_usage_events_local", period, now);

test("最初の1局までの段階のイベントを足しても、イベントの KPI は変わらない", async () => {
  const before = await read(fakeEventRows());
  expect(before.visitingBrowsers).toBeGreaterThan(0);
  expect(before.matchStartRate.numerator).toBeGreaterThan(0);
  expect(await read([...fakeEventRows(), ...funnelEventRows()])).toEqual(before);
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
  expect(tests).toContain(
    "blob1 NOT IN ('page_viewed', 'entry_opened', 'entry_submitted', 'room_created', 'room_joined', 'entry_failed', 'guest_created', 'room_closed_unstarted', 'local_cpu_match_started', 'local_cpu_match_ended')",
  );
});
