import type { EventKpi } from "@tetraboard/protocol";
import { localCpuMatchEntries } from "@tetraboard/protocol/funnel-events";
import { eventNumber, eventText, eventTimestamp } from "./eventColumns";
import { dayMs, japanDate } from "./period";
import type { QueryRow, UsageEventQuery } from "./query";

type LocalCpuMatches = EventKpi["localCpuMatches"];
type Breakdown = LocalCpuMatches["daily"][number]["breakdown"][number];

const matchKey = (browser: string, id: string) => JSON.stringify([browser, id]);

export async function readLocalCpuMatchRows(
  query: UsageEventQuery,
  dataset: string,
  { from, to, toMs }: { from: string; to: string; toMs: number },
  nowMs: number,
) {
  const identity = "blob2, blob4, blob5, blob6, blob7";
  const starts = await query.rows(
    `SELECT timestamp, ${identity}, double1 FROM ${dataset}
     WHERE blob1 = 'local_cpu_match_started' AND timestamp >= $from AND timestamp < $to
     ORDER BY timestamp, ${identity}, double1`,
    { from, to },
  );
  const ends = await query.rows(
    `SELECT timestamp, ${identity}, double3, double4 FROM ${dataset}
     WHERE blob1 = 'local_cpu_match_ended' AND timestamp >= $from AND timestamp < $to
     ORDER BY timestamp, ${identity}, double3, double4`,
    { from, to: new Date(Math.max(toMs, nowMs)).toISOString() },
  );
  return { localCpuStarts: starts, localCpuEnds: ends };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  return (
    (values[Math.floor((values.length - 1) / 2)]! + values[Math.floor(values.length / 2)]!) / 2
  );
}

export function summarizeLocalCpuMatches(
  starts: QueryRow[],
  ends: QueryRow[],
  period: { fromMs: number; toMs: number },
) {
  const daily = new Map<string, Map<string, Breakdown>>();
  for (let atMs = period.fromMs; atMs < period.toMs; atMs += dayMs) {
    daily.set(japanDate(atMs), new Map());
  }
  const completions = new Map<string, QueryRow>();
  for (const row of ends) {
    if (eventText(row, "blob7") !== "completed") continue;
    const key = matchKey(eventText(row, "blob4"), eventText(row, "blob6"));
    if (!completions.has(key)) completions.set(key, row);
  }
  const browsers = new Set<string>();
  const matches = new Set<string>();
  const moveCounts: number[] = [];
  const durations: number[] = [];
  for (const row of starts) {
    const browser = eventText(row, "blob4");
    const id = eventText(row, "blob6");
    const key = matchKey(browser, id);
    if (!browser || !id || matches.has(key)) continue;
    const source = eventText(row, "blob7");
    const entry = localCpuMatchEntries.find((value) => value === source);
    const cpuLevel = eventNumber(row, "double1");
    const groups = daily.get(japanDate(eventTimestamp(row)));
    if (!groups || !entry || (cpuLevel !== 1 && cpuLevel !== 2)) continue;
    matches.add(key);
    browsers.add(browser);
    const groupKey = `${entry}:${cpuLevel}`;
    const group = groups.get(groupKey) ?? { entry, cpuLevel, started: 0, completed: 0 };
    group.started++;
    const completion = completions.get(key);
    if (completion) {
      group.completed++;
      moveCounts.push(eventNumber(completion, "double3"));
      durations.push(eventNumber(completion, "double4"));
    }
    groups.set(groupKey, group);
  }
  const matchesKpi: LocalCpuMatches = {
    daily: [...daily].map(([date, groups]) => ({ date, breakdown: [...groups.values()] })),
    medianMoveCount: median(moveCounts),
    medianDurationMs: median(durations),
  };
  return { browsers, matchesKpi };
}
