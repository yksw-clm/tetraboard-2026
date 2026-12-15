import {
  avatarFramesHeader,
  tiedWinnerAvatarFrames,
  tournamentListSchema,
  tournamentParticipationSchema,
  type GameId,
} from "@tetraboard/protocol";
import { loadSession } from "#lib/client/session.svelte.ts";

export async function request(path: string, signal: AbortSignal, headers?: HeadersInit) {
  const response = await fetch("/api/tournaments" + path, {
    credentials: "same-origin",
    cache: "no-store",
    headers,
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (response.status === 401) void loadSession();
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      body && typeof body === "object" && "message" in body && typeof body.message === "string"
        ? body.message
        : "通信に失敗しました。もう一度お試しください。",
    );
  return body;
}
export async function readTournamentList(
  game: GameId | "all",
  cursor: string | undefined,
  signal: AbortSignal,
  frames?: "1" | typeof tiedWinnerAvatarFrames,
) {
  const query = new URLSearchParams({ game });
  if (cursor) query.set("cursor", cursor);
  return tournamentListSchema.parse(
    await request("?" + query, signal, frames ? { [avatarFramesHeader]: frames } : undefined),
  );
}
export async function readTournamentParticipation(id: number, signal: AbortSignal) {
  return tournamentParticipationSchema.parse(await request(`/${id}/participation`, signal));
}
