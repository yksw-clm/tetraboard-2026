import { BoardRequestError } from "./requestError.ts";
import { getPublicMatchContract, tournamentDetailSchema } from "@tetraboard/protocol";

export async function readBoardMatch(id: string, signal: AbortSignal) {
  const response = await fetch("/api" + getPublicMatchContract.pathFor(id), {
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new BoardRequestError(response.status, "棋譜を表示できません。");
  return getPublicMatchContract.response.parse(await response.json()).match;
}
export async function readBoardTournamentName(id: number, signal: AbortSignal) {
  const response = await fetch("/api/tournaments/" + id, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Tournament unavailable");
  return tournamentDetailSchema.parse(await response.json()).tournament.name;
}
