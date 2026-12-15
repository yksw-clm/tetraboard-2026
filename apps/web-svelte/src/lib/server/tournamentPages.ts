import {
  formatTournamentPoints,
  getTournamentSettings,
  tournamentDetailSchema,
  tournamentListSchema,
  tournamentRulesSummary,
  tournamentSettingsDescription,
  tournamentStandingsSchema,
  tournamentStatusLabels,
  type TournamentStage,
} from "@tetraboard/protocol";
import { gameCatalog } from "@tetraboard/protocol/games";
import {
  tournamentDate,
  tournamentDetailPath,
  tournamentListMetadata,
  tournamentDetailMetadata,
} from "@tetraboard/protocol/tournament-pages";
import { gameThemes } from "../appTheme.ts";
import { isProductionOrigin } from "./site.ts";

type Environment = { APP_ORIGIN: string; API: { fetch(request: Request): Promise<Response> } };
type Item = { path: string; name: string; game: string; date: string };
const notFound = Symbol("notFound");
const titles = {
  active: "開催中",
  settling: "開催中",
  upcoming: "次回の大会",
  finished: "過去の大会",
} satisfies Record<TournamentStage, string>;

async function readPage(env: Environment, signal: AbortSignal, id?: number) {
  const origin = env.APP_ORIGIN;
  const get = async (path: string) => {
    signal.throwIfAborted();
    const response = await env.API.fetch(
      new Request(new URL("/api/tournaments" + path, origin), { signal }),
    );
    if (response.status === 404 && path === `/${id}`) return notFound;
    if (!response.ok) throw new Error("大会情報を取得できませんでした。");
    return response.json();
  };
  const seen = new Set<string>();
  function next(cursor: string | null) {
    if (!cursor) return "";
    if (seen.has(cursor)) throw new Error("大会情報の続きを取得できませんでした。");
    seen.add(cursor);
    return "&cursor=" + encodeURIComponent(cursor);
  }
  let cursor = "";
  if (id === undefined) {
    const sections = [...new Set(Object.values(titles))].map((title) => ({
      title,
      items: [] as Item[],
    }));
    do {
      const page = tournamentListSchema.parse(await get("?game=all" + cursor));
      for (const t of page.tournaments) {
        sections
          .find((s) => s.title === titles[t.status])!
          .items.push({
            path: tournamentDetailPath(t.id),
            name: t.name,
            game: gameCatalog[t.game].name,
            date: tournamentDate(t.startsAtMs, t.endsAtMs),
          });
      }
      cursor = next(page.nextCursor);
    } while (cursor);
    return { metadata: tournamentListMetadata(origin), sections };
  }
  const body = await get("/" + id);
  if (body === notFound) return null;
  const { tournament: t } = tournamentDetailSchema.parse(body);
  const settings = getTournamentSettings(t);
  const game = settings.game;
  const standings: { rank: number; name: string; points: string }[] = [];
  if (t.finalizedAtMs !== null) {
    do {
      const page = tournamentStandingsSchema.parse(await get(`/${id}/standings?all=1` + cursor));
      for (const { rank, name, pointsUnits } of page.standings) {
        if (rank !== null)
          standings.push({ rank, name, points: formatTournamentPoints(pointsUnits) });
      }
      cursor = next(page.nextCursor);
    } while (cursor);
  }
  return {
    metadata: tournamentDetailMetadata(origin, { ...t, game }),
    detail: {
      game,
      name: t.name,
      date: tournamentDate(t.startsAtMs, t.endsAtMs),
      status: tournamentStatusLabels[t.status],
      entryCount: t.entryCount,
      description: t.description,
      rulesDescription: t.rulesDescription,
      summary: tournamentRulesSummary,
      settings: tournamentSettingsDescription(settings),
      standings: t.finalizedAtMs !== null ? standings : null,
    },
  };
}

export function validTournamentId(value: string) {
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
}

// null は 404、undefined は取得失敗。後者は Worker と同じく 200 で起動してブラウザで再取得します。
export async function tournamentPage(env: Environment, value?: string) {
  const id = value === undefined ? undefined : Number(value);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function read() {
    if (value !== undefined && !validTournamentId(value)) return null;
    try {
      return await Promise.race([
        readPage(env, controller.signal, id),
        new Promise<undefined>((resolve) => {
          timer = setTimeout(() => {
            resolve(undefined);
            controller.abort();
          }, 1500);
        }),
      ]);
    } catch {
      console.error("Published tournament data unavailable");
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
  const content = await read();
  const game = content?.detail?.game ?? "four-shogi";
  return {
    headers: {
      "Cache-Control": "no-store",
      ...(!content || !isProductionOrigin(env.APP_ORIGIN)
        ? { "X-Robots-Tag": "noindex, follow" }
        : {}),
    },
    content,
    shell:
      id === undefined
        ? { ownMain: true }
        : {
            ownMain: true,
            homeTo: gameCatalog[game].lobbyPath,
            homeLabel: `TetraBoard ${gameCatalog[game].name}のロビー`,
            theme: gameThemes[game],
          },
  };
}
export type TournamentContent = Awaited<ReturnType<typeof tournamentPage>>["content"];
