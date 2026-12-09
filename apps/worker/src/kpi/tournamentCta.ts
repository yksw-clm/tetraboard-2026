import type { EventKpi } from "@tetraboard/protocol";
import {
  tournamentCtaPlacements,
  tournamentEntrySources,
} from "@tetraboard/protocol/funnel-events";
import { eligibleEventFilter, ratio } from "./calculations";
import { eventNumber, eventText, eventTimestamp } from "./eventColumns";
import { dayMs, japanDayStart, weekMs, type kpiPeriod } from "./period";
import type { QueryRow, UsageEventQuery } from "./query";

type TournamentCtaKpi = NonNullable<EventKpi["tournamentCta"]>;
type Eligible = (row: QueryRow) => boolean;

async function readTournamentCtaRows(
  query: UsageEventQuery,
  dataset: string,
  { from, to, toMs }: ReturnType<typeof kpiPeriod>,
  nowMs: number,
) {
  const identity = "blob2, blob4, blob5";
  const placementColumns = `${identity}, blob7`;
  const period = { from, to };
  const observation = { from, to: new Date(Math.min(toMs + dayMs + weekMs, nowMs)).toISOString() };
  const views = await query.rows(
    `SELECT timestamp, ${placementColumns} FROM ${dataset}
     WHERE blob1 = 'tournament_cta_viewed' AND timestamp >= $from AND timestamp < $to
     ORDER BY timestamp, ${placementColumns}`,
    period,
  );
  const clicks = await query.rows(
    `SELECT ${placementColumns}, COUNT(*) AS count FROM ${dataset}
     WHERE blob1 = 'tournament_cta_clicked' AND timestamp >= $from AND timestamp < $to
     GROUP BY ${placementColumns} ORDER BY ${placementColumns}`,
    period,
  );
  const entries = await query.rows(
    `SELECT ${placementColumns}, COUNT(*) AS count FROM ${dataset}
     WHERE blob1 = 'tournament_entered' AND timestamp >= $from AND timestamp < $to
     GROUP BY ${placementColumns} ORDER BY ${placementColumns}`,
    period,
  );
  const participants = await query.rows(
    `SELECT timestamp, ${identity}, blob6 FROM ${dataset}
     WHERE blob1 = 'match_participant' AND timestamp >= $from AND timestamp < $to
     ORDER BY timestamp, ${identity}, blob6`,
    observation,
  );
  const starts = await query.rows(
    `SELECT blob2, blob6, COUNT(*) AS count FROM ${dataset}
     WHERE blob1 = 'match_started' AND blob2 = '1' AND timestamp >= $from AND timestamp < $to
     GROUP BY blob2, blob6 ORDER BY blob2, blob6`,
    observation,
  );
  const ends = await query.rows(
    `SELECT blob6, blob7, COUNT(*) AS count FROM ${dataset}
     WHERE blob1 = 'match_ended' AND blob7 = 'completed' AND timestamp >= $from AND timestamp < $to
     GROUP BY blob6, blob7 ORDER BY blob6, blob7`,
    observation,
  );

  return { views, clicks, entries, participants, starts, ends };
}

export async function readTournamentCta(
  query: UsageEventQuery,
  dataset: string,
  bounds: ReturnType<typeof kpiPeriod>,
  nowMs: number,
  tests: QueryRow[],
): Promise<TournamentCtaKpi | null> {
  try {
    const { views, clicks, entries, participants, starts, ends } = await readTournamentCtaRows(
      query,
      dataset,
      bounds,
      nowMs,
    );
    const eligible = eligibleEventFilter(tests);
    return {
      placements: summarizePlacements(
        views.filter(eligible),
        clicks.filter(eligible),
        completedParticipationTimes(participants, starts, ends, eligible),
        nowMs,
      ),
      entries: tournamentEntrySources.map((source) => ({
        source,
        count: entries.reduce(
          (count, row) =>
            eventText(row, "blob7") === source && eligible(row)
              ? count + eventNumber(row, "count")
              : count,
          0,
        ),
      })),
    };
  } catch {
    // SQL エラー本文に識別子が含まれ得るため、計測が取れなかったことだけを記録します。
    console.warn("Tournament CTA KPI unavailable");
    return null;
  }
}

function summarizePlacements(
  views: QueryRow[],
  clicks: QueryRow[],
  participationTimes: Map<string, number[]>,
  nowMs: number,
): TournamentCtaKpi["placements"] {
  return tournamentCtaPlacements.map((placement) => {
    const firstView = new Map<string, number>();
    for (const row of views) {
      if (eventText(row, "blob7") !== placement) continue;
      const browser = eventText(row, "blob4");
      if (!browser) continue;
      const at = eventTimestamp(row);
      firstView.set(browser, Math.min(firstView.get(browser) ?? at, at));
    }
    const clickingBrowsers = new Set(
      clicks
        .filter((row) => eventText(row, "blob7") === placement)
        .map((row) => eventText(row, "blob4")),
    );
    const clicked = { numerator: 0, denominator: 0, observing: 0 };
    const viewedOnly = { numerator: 0, denominator: 0, observing: 0 };
    let clickedBrowsers = 0;
    for (const [browser, at] of firstView) {
      const clickedHere = clickingBrowsers.has(browser);
      const cohort = clickedHere ? clicked : viewedOnly;
      if (clickedHere) clickedBrowsers++;
      const nextDay = japanDayStart(at) + dayMs;
      const end = nextDay + weekMs;
      if (nowMs < end) {
        cohort.observing++;
        continue;
      }
      cohort.denominator++;
      if (participationTimes.get(browser)?.some((time) => time >= nextDay && time < end))
        cohort.numerator++;
    }
    return {
      placement,
      viewedBrowsers: firstView.size,
      clickRate: ratio(clickedBrowsers, firstView.size),
      replayWithin7Days: {
        clicked: {
          ...ratio(clicked.numerator, clicked.denominator),
          observing: clicked.observing,
        },
        viewedOnly: {
          ...ratio(viewedOnly.numerator, viewedOnly.denominator),
          observing: viewedOnly.observing,
        },
      },
    };
  });
}

function completedParticipationTimes(
  participants: QueryRow[],
  starts: QueryRow[],
  ends: QueryRow[],
  eligible: Eligible,
) {
  const testMatches = new Set(
    starts.filter((row) => eventText(row, "blob2") === "1").map((row) => eventText(row, "blob6")),
  );
  const completed = new Set(
    ends
      .filter((row) => eventText(row, "blob7") === "completed")
      .map((row) => eventText(row, "blob6")),
  );
  const times = new Map<string, number[]>();
  for (const row of participants) {
    const browser = eventText(row, "blob4");
    const match = eventText(row, "blob6");
    if (!browser || !match || testMatches.has(match) || !completed.has(match) || !eligible(row))
      continue;
    const browserTimes = times.get(browser) ?? [];
    browserTimes.push(eventTimestamp(row));
    times.set(browser, browserTimes);
  }
  return times;
}
