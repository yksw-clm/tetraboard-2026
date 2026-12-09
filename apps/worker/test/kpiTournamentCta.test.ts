import { expect, test } from "vitest";
import type {
  TournamentCtaPlacement,
  TournamentEntrySource,
} from "@tetraboard/protocol/funnel-events";
import { ratio } from "../src/kpi/calculations";
import { readEventKpi } from "../src/kpi/events";
import { eventRow, fakeEventRows, fixedUsageQuery, localEnd, localStart } from "./kpiFixtures";

const period = { from: "1981-01-01", to: "1981-01-05" };
const now = Date.parse("1981-01-11T00:00:00+09:00");
const read = (rows: ReturnType<typeof fakeEventRows>) =>
  readEventKpi(fixedUsageQuery(rows), "usage", period, now);

const at = (row: ReturnType<typeof eventRow>, time: string) => ({
  ...row,
  timestamp: new Date(Date.parse(`${time}+09:00`)).toISOString(),
});
const tournament = { game: "four-reversi", tournamentId: 1, isTest: false } as const;
const view = (
  browserId: string,
  time = "1981-01-01T23:59:00",
  placement: TournamentCtaPlacement = "room_result",
) =>
  at(
    eventRow({
      ...tournament,
      name: "tournament_cta_viewed",
      browserId,
      placement,
      status: "active",
      entryStatus: "entered",
    }),
    time,
  );
const click = (
  browserId: string,
  placement: TournamentCtaPlacement = "room_result",
  time = "1981-01-02T00:00:00",
) =>
  at(
    eventRow({
      ...tournament,
      tournamentId: 2,
      name: "tournament_cta_clicked",
      browserId,
      placement,
      status: "active",
      action: "join",
    }),
    time,
  );
const entry = (browserId: string, source: TournamentEntrySource, count = 1) =>
  at(
    eventRow({ ...tournament, name: "tournament_entered", browserId, source }, count),
    "1981-01-05T12:00:00",
  );
const participant = (browserId: string, matchId: string, time: string) =>
  at(
    eventRow({ name: "match_participant", isTest: false, browserId, matchId, isGuest: true }),
    time,
  );
const matchEnd = (matchId: string, time: string, result: "completed" | "abandoned" = "completed") =>
  at(
    eventRow({
      name: "match_ended",
      isTest: false,
      matchId,
      result,
      reason: "done",
      durationMs: 1,
    }),
    time,
  );
const markTest = (browserId: string, time: string) =>
  at(
    eventRow({
      name: "client_error",
      isTest: true,
      browserId,
      page: "lobby",
      kind: "error",
      message: "test",
    }),
    time,
  );
const observed = (numerator: number, denominator: number, observing = 0) => ({
  ...ratio(numerator, denominator),
  observing,
});

test("置き場所ごとの最初の表示から翌日以降7日間を観測し、押下の有無で分ける", async () => {
  const result = await read([
    view("clicked-replay", "1981-01-02T23:59:00"),
    view("clicked-replay"),
    view("clicked-replay", "1981-01-02T23:59:00", "practice_result"),
    click("clicked-replay"),
    click("clicked-replay"),
    participant("clicked-replay", "next-day", "1981-01-02T00:00:00"),
    matchEnd("next-day", "1981-01-02T00:05:00"),
    view("same-day"),
    click("same-day"),
    participant("same-day", "same-day", "1981-01-01T23:59:59.999"),
    matchEnd("same-day", "1981-01-02T00:05:00"),
    view("last-day"),
    view("last-day", "1981-01-03T12:00:00", "practice_result"),
    click("last-day", "practice_result"),
    participant("last-day", "last-day", "1981-01-08T23:59:59.999"),
    matchEnd("last-day", "1981-01-09T00:05:00"),
    markTest("last-day", "1981-01-08T12:00:00"),
    view("end-boundary"),
    participant("end-boundary", "end-boundary", "1981-01-09T00:00:00"),
    matchEnd("end-boundary", "1981-01-09T00:05:00"),
    view("observing-clicked", "1981-01-04T13:00:00"),
    click("observing-clicked", "room_result", "1981-01-04T13:01:00"),
    participant("observing-clicked", "observing", "1981-01-05T00:00:00"),
    matchEnd("observing", "1981-01-05T00:05:00"),
    view("observing-viewed", "1981-01-05T23:59:59.999"),
    click("observing-viewed", "room_result", "1981-01-06T00:00:00"),
    view("outside-period", "1980-12-31T23:59:59.999"),
    view("outside-period", "1981-01-06T00:00:00"),
    click("outside-period"),
    view(""),
    click(""),
    { ...view("unknown-placement"), blob7: "unknown" },
  ]);
  expect(result.tournamentCta?.placements).toEqual([
    {
      placement: "room_result",
      viewedBrowsers: 6,
      clickRate: ratio(3, 6),
      replayWithin7Days: { clicked: observed(1, 2, 1), viewedOnly: observed(1, 2, 1) },
    },
    {
      placement: "practice_result",
      viewedBrowsers: 2,
      clickRate: ratio(1, 2),
      replayWithin7Days: { clicked: observed(1, 1), viewedOnly: observed(0, 1) },
    },
    {
      placement: "general_lobby",
      viewedBrowsers: 0,
      clickRate: ratio(0, 0),
      replayWithin7Days: { clicked: observed(0, 0), viewedOnly: observed(0, 0) },
    },
  ]);
});

test("テストのブラウザ・テスト対局・未完了局・ローカルCPU対局を除き、エントリーはイベント数を数える", async () => {
  const before = await read(fakeEventRows());
  const result = await read([
    ...fakeEventRows(),
    markTest("test-browser", "1981-01-05T12:00:00"),
    view("test-browser"),
    click("test-browser"),
    entry("test-browser", "room_result", 50),
    { ...view("visitor", "1981-01-03T23:00:00", "general_lobby"), blob2: "1" },
    view("visitor", "1981-01-02T23:59:00"),
    click("visitor", "room_result", "1981-01-03T00:00:00"),
    at(
      eventRow({
        name: "match_started",
        isTest: true,
        matchId: "test-match",
        mode: "singles",
        matchKind: "normal",
        humans: 2,
        cpus: 0,
      }),
      "1981-01-06T12:00:00",
    ),
    participant("visitor", "test-match", "1981-01-06T12:00:00"),
    matchEnd("test-match", "1981-01-06T12:05:00"),
    participant("visitor", "unfinished", "1981-01-07T12:00:00"),
    matchEnd("unfinished", "1981-01-07T12:05:00", "abandoned"),
    matchEnd("unfinished", "1981-01-11T00:00:00.001"),
    at(localStart("visitor", "practice"), "1981-01-08T12:00:00"),
    at(localEnd("visitor", "practice", 24), "1981-01-08T12:05:00"),
    entry("visitor", "room_result", 2),
    entry("visitor", "room_result"),
    entry("visitor", "practice_result"),
    entry("visitor", "general_lobby", 4),
    entry("visitor", "lobby", 5),
    entry("visitor", "detail", 6),
    { ...entry("visitor", "detail"), blob7: "unknown" },
    at(entry("visitor", "detail"), "1981-01-06T00:00:00"),
  ]);
  expect(result).toEqual({ ...before, tournamentCta: result.tournamentCta });
  expect(result.tournamentCta?.placements[0]).toEqual({
    placement: "room_result",
    viewedBrowsers: 1,
    clickRate: ratio(1, 1),
    replayWithin7Days: { clicked: observed(0, 1), viewedOnly: observed(0, 0) },
  });
  expect(result.tournamentCta?.entries).toEqual([
    { source: "room_result", count: 3 },
    { source: "practice_result", count: 1 },
    { source: "general_lobby", count: 4 },
    { source: "lobby", count: 5 },
    { source: "detail", count: 6 },
  ]);
  expect(before.tournamentCta?.entries).toEqual(
    result.tournamentCta?.entries.map(({ source }) => ({ source, count: 0 })),
  );
});
