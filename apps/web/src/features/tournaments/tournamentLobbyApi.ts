import { tournamentLobbySectionsSchema, type TournamentLobbySections } from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";
import { sameFetchedValue } from "../../shared/fetchStore";
import { accountRequest } from "../account/accountApi";
import { parseTournamentData, requestSignal } from "./tournamentRequest";

export function sameTournamentSections(a: TournamentLobbySections, b: TournamentLobbySections) {
  return sameFetchedValue(a.current, b.current) && sameFetchedValue(a.upcoming, b.upcoming);
}

export async function readLobbyTournaments(game: GameId | "all", signal?: AbortSignal) {
  const query = new URLSearchParams({ view: "sections", game });
  return parseTournamentData(
    tournamentLobbySectionsSchema,
    await accountRequest(`/api/tournaments/lobby?${query}`, { signal: requestSignal(signal) }),
  );
}
