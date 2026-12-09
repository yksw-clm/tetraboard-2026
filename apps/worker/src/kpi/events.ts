import type { KpiQuery } from "@tetraboard/protocol";
import { funnelEventNames } from "@tetraboard/protocol/funnel-events";
import { calculateEventKpi, registrationLookbackMs } from "./calculations";
import { readLocalCpuMatchRows } from "./localCpuMatches";
import { kpiPeriod } from "./period";
import { usageDataset, type UsageEventQuery } from "./query";
import { readTournamentCta } from "./tournamentCta";

function readTestIdentities(
  query: UsageEventQuery,
  dataset: string,
  { from, to }: ReturnType<typeof kpiPeriod>,
) {
  // client_error も含め、期間内に一度でもテストと記録された本人を除外します。
  // 最初の1局までの段階のイベントは、既存の KPI を変えないようテストの判定に使いません。
  return query.rows(
    `SELECT blob4, blob5, COUNT(*) AS count FROM ${dataset}
     WHERE blob2 = '1' AND blob1 NOT IN (${funnelEventNames.map((name) => `'${name}'`).join(", ")})
       AND timestamp >= $from AND timestamp < $to
     GROUP BY blob4, blob5 ORDER BY blob4, blob5`,
    { from, to },
  );
}

export async function readEventKpi(
  query: UsageEventQuery,
  datasetName: string | undefined,
  period: KpiQuery,
  nowMs: number,
) {
  const dataset = usageDataset(datasetName);
  const bounds = kpiPeriod(period);
  const { from, to, fromMs, toMs } = bounds;
  const grouped = (event: string, columns: string[], until = to) =>
    query.rows(
      `SELECT ${columns.join(", ")}, COUNT(*) AS count FROM ${dataset}
     WHERE blob1 = '${event}' AND timestamp >= $from AND timestamp < $to
     GROUP BY ${columns.join(", ")} ORDER BY ${columns.join(", ")}`,
      { from, to: until },
    );
  const identity = ["blob2", "blob4", "blob5"];
  const tests = await readTestIdentities(query, dataset, bounds);
  const visits = await grouped("visit_started", [
    ...identity,
    "blob8",
    "blob10",
    "blob11",
    "blob12",
    "blob13",
  ]);
  const participants = await grouped("match_participant", [...identity, "blob6"]);
  const starts = await grouped("match_started", ["blob2", "blob6", "double2"]);
  // 期間末をまたいで完了した局も、期間内に開始した局の完了率へ含めます。
  const ends = await grouped(
    "match_ended",
    ["blob6", "blob7"],
    new Date(Math.max(toMs, nowMs)).toISOString(),
  );
  const registration = await query.rows(
    `SELECT timestamp, blob2, blob4, blob5, blob6, blob7, blob8, blob3 FROM ${dataset}
     WHERE blob1 = 'registration' AND timestamp >= $from AND timestamp < $to
     ORDER BY timestamp ASC`,
    { from: new Date(fromMs - registrationLookbackMs).toISOString(), to },
  );
  const matchmaking = await grouped("matchmaking", [...identity, "blob7", "double1"]);
  // ローカルCPU対局の取得に失敗しても、通常の指標と月次の保存は続けます。
  const localCpuMatches = await readLocalCpuMatchRows(query, dataset, bounds, nowMs).catch(() => {
    // SQL エラーには識別子等が含まれ得るため、その本文をログへ出しません。
    console.warn("Local CPU match KPI unavailable");
    return null;
  });
  return {
    ...calculateEventKpi(
      { tests, visits, participants, starts, ends, registration, matchmaking, localCpuMatches },
      bounds,
    ),
    tournamentCta: await readTournamentCta(query, dataset, bounds, nowMs, tests),
  };
}
