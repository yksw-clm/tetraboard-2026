import { usageDataPoint, type UsageEvent } from "../src/usageEvents/events";
import type { EventRows } from "../src/kpi/calculations";
import type { UsageEventQuery, QueryRow } from "../src/kpi/query";
import { funnelEventNames } from "@tetraboard/protocol/funnel-events";

export function eventRow(event: UsageEvent, count = 1): QueryRow {
  const point = usageDataPoint(event);
  return {
    ...Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [`blob${i + 1}`, point.blobs[i] ?? ""]),
    ),
    ...Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [`double${i + 1}`, point.doubles[i] ?? 0]),
    ),
    count,
    timestamp: "1981-01-02T03:00:00.000Z",
  };
}

export function eventRows(events: QueryRow[]): EventRows {
  const named = (name: string) => events.filter((row) => row.blob1 === name);
  return {
    tests: events.filter(
      (row) => row.blob2 === "1" && !funnelEventNames.some((name) => name === row.blob1),
    ),
    visits: named("visit_started"),
    participants: named("match_participant"),
    starts: named("match_started"),
    ends: named("match_ended"),
    registration: named("registration"),
    matchmaking: named("matchmaking"),
    localCpuMatches: {
      starts: named("local_cpu_match_started"),
      ends: named("local_cpu_match_ended"),
    },
  };
}

export function fixedUsageQuery(events: QueryRow[]): UsageEventQuery {
  return {
    async rows(sql, params) {
      const name = /blob1 = '([a-z_]+)'/.exec(sql)?.[1];
      const excluded = new Set(
        /blob1 NOT IN \(([^)]*)\)/
          .exec(sql)?.[1]
          ?.split(",")
          .map((value) => value.trim().replace(/^'|'$/g, "")) ?? [],
      );
      const rows = (
        name
          ? events.filter((row) => row.blob1 === name)
          : events.filter((row) => row.blob2 === "1" && !excluded.has(String(row.blob1)))
      ).filter(
        (row) =>
          String(row.timestamp) >= String(params.from) && String(row.timestamp) < String(params.to),
      );
      if (name === "registration") {
        const columns = [
          "timestamp",
          "blob2",
          "blob4",
          "blob5",
          "blob6",
          "blob7",
          "blob8",
          "blob3",
        ];
        return rows
          .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)))
          .map((row) => Object.fromEntries(columns.map((column) => [column, row[column]])));
      }
      return rows;
    },
  };
}

export function visit(browserId: string, accountId?: string) {
  return eventRow({
    name: "visit_started",
    isTest: false,
    browserId,
    accountId,
    page: "lobby",
    referrerClass: "search",
    utmSource: "source",
    device: "pc",
  });
}

export function localStart(
  browserId: string,
  localMatchId: string,
  accountId?: string,
  secondDay = false,
) {
  return {
    ...eventRow({
      name: "local_cpu_match_started",
      game: "four-shogi",
      isTest: false,
      browserId,
      accountId,
      localMatchId,
      cpuLevel: secondDay ? 2 : 1,
      entry: secondDay ? "restart" : "top_button",
      mode: "singles",
      cpus: 3,
    }),
    timestamp: secondDay ? "1981-01-01 15:00:00" : "1980-12-31T15:00:00Z",
  };
}

export function localEnd(
  browserId: string,
  localMatchId: string,
  moves: number,
  cpuLevel: 1 | 2 = 1,
) {
  return eventRow({
    name: "local_cpu_match_ended",
    game: "four-shogi",
    isTest: false,
    browserId,
    localMatchId,
    cpuLevel,
    result: "completed",
    reason: "finished",
    rank: 1,
    moveCount: moves,
    durationMs: moves * 1000,
  });
}

export function fakeEventRows(registeredAccountId = "registered-account") {
  return [
    visit("visitor"),
    visit("visitor"),
    visit("other"),
    eventRow({
      name: "match_participant",
      isTest: false,
      browserId: "visitor",
      matchId: "match",
      isGuest: true,
    }),
    eventRow({
      name: "match_started",
      isTest: false,
      matchId: "match",
      mode: "singles",
      matchKind: "normal",
      humans: 2,
      cpus: 0,
    }),
    eventRow({
      name: "match_ended",
      isTest: false,
      matchId: "match",
      result: "completed",
      reason: "done",
      durationMs: 10,
    }),
    eventRow({
      name: "registration",
      isTest: false,
      flowId: "flow",
      stage: "entry",
      entry: "login-page",
    }),
    ...["visitor", "other"].map((browserId) =>
      eventRow({
        name: "registration",
        isTest: false,
        browserId,
        accountId: registeredAccountId,
        flowId: "flow",
        stage: "registered",
        entry: "login-page",
      }),
    ),
    eventRow({
      name: "matchmaking",
      isTest: false,
      operationId: "operation",
      stage: "matched",
      reason: null,
      rated: true,
      waitingMs: 1000,
    }),
  ];
}

// 段階のイベント。テストの印があっても、KPI のテスト判定には使わない前提の行です。
export function funnelEventRows() {
  const game = "reversi" as const;
  const room = "01234567-89ab-4cde-8fab-0123456789ab";
  return (["visitor", "other"] as const).flatMap((browserId) =>
    (
      [
        { name: "page_viewed", page: "lobby", game },
        { name: "entry_opened", intent: "quick", game },
        { name: "entry_submitted", intent: "quick", game },
        { name: "room_created", intent: "quick", game, roomInstanceId: room, cpus: 1 },
        { name: "room_joined", intent: "join", game, roomInstanceId: room },
        { name: "entry_failed", intent: "join", game, reason: "room_full" },
        { name: "guest_created" },
        { name: "room_closed_unstarted", game, roomInstanceId: room, waitingMs: 5000, cpus: 1 },
        {
          name: "local_cpu_match_started",
          game: "four-shogi",
          localMatchId: room,
          cpuLevel: 1,
          entry: "top_button",
          mode: "singles",
          cpus: 3,
        },
        {
          name: "local_cpu_match_ended",
          game: "four-shogi",
          localMatchId: room,
          cpuLevel: 1,
          result: "completed",
          reason: "finished",
          rank: 1,
          moveCount: 24,
          durationMs: 75_000,
        },
      ] as const
    ).flatMap((event) =>
      [false, true].map((isTest) =>
        eventRow({ ...event, isTest, browserId, accountId: "registered-account" }),
      ),
    ),
  );
}
