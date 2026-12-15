import type { TournamentCtaTarget } from "@tetraboard/protocol";
import type { FunnelEventInput, TournamentEntrySource } from "@tetraboard/protocol/funnel-events";
import { tournamentListDate, tournamentRemainingTime } from "./tournamentPresentation.ts";

type EntryStatus = Extract<FunnelEventInput, { name: "tournament_cta_viewed" }>["entryStatus"];
type Action = Extract<FunnelEventInput, { name: "tournament_cta_clicked" }>["action"];

export function tournamentCtaAction(
  status: TournamentCtaTarget["status"],
  entryStatus: EntryStatus,
  guest: boolean,
): { kind: Action; label: string } {
  if (entryStatus === "not_entered")
    return { kind: "entry", label: guest ? "ゲストでエントリー" : "エントリー" };
  if (entryStatus === "entered" && status === "active")
    return { kind: "join", label: "大会に参加" };
  return { kind: "detail", label: "詳細へ" };
}

export function tournamentEntryState(source: TournamentEntrySource, action: Action) {
  return {
    tournamentEntrySource: source,
    ...(action === "entry" && { tournamentEntryRequested: true as const }),
  };
}

export function tournamentCtaDetails(tournament: TournamentCtaTarget, now: number) {
  const active = tournament.status === "active";
  const time = active
    ? `残り ${tournamentRemainingTime(tournament, now)}`
    : tournamentListDate(tournament.startsAtMs, tournament.endsAtMs, now);
  return `${time} · ${tournament.entryCount}人が${active ? "参加中" : "エントリー中"}`;
}
