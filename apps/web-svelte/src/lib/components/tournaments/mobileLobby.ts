import {
  getTournamentSettings,
  type GameId,
  type TournamentLobbySections,
  type TournamentPublic,
  type TournamentStage,
} from "@tetraboard/protocol";

import type { TimedTournament } from "./tournamentList.ts";

function mobileStage(
  t: Pick<TournamentPublic, "status" | "startsAtMs" | "endsAtMs">,
  now: number,
): TournamentStage {
  if (!now || t.status === "finished" || t.status === "settling") return t.status;
  return now < t.startsAtMs ? "upcoming" : now < t.endsAtMs ? "active" : "settling";
}

export function mobileLobby(game: GameId, sections: TournamentLobbySections, now: number) {
  const active: TournamentPublic[] = [];
  const upcoming: TournamentPublic[] = [];
  const stages = new Map<number, TournamentStage>();
  for (const t of [...sections.current, ...sections.upcoming]) {
    if (getTournamentSettings(t).game !== game) continue;
    const status = mobileStage(t, now);
    stages.set(t.id, status);
    if (status === "active") active.push({ ...t, status });
    if (status === "upcoming") upcoming.push({ ...t, status });
  }
  if (now) active.sort((a, b) => b.endsAtMs - a.endsAtMs || b.id - a.id);
  function order(status: string) {
    return status === "active" ? 0 : status === "upcoming" ? 1 : 2;
  }
  function list(items: TimedTournament[]) {
    return items
      .flatMap((t) => {
        const stage = stages.get(t.id);
        if (stage === "active" || stage === "upcoming") return [];
        if (t.status === "finished") return [t];
        return [{ ...t, status: stage ? ("settling" as const) : mobileStage(t, now) }];
      })
      .sort((a, b) => order(a.status) - order(b.status));
  }
  return { active, upcoming, list, now, announcedId: now ? upcoming[0]?.id : undefined };
}
export type MobileLobby = ReturnType<typeof mobileLobby>;
