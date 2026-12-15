import { writable } from "svelte/store";
import type { TournamentLobbySections } from "@tetraboard/protocol";

export const tournamentClock = writable<
  { sections: TournamentLobbySections; now: number } | undefined
>();
