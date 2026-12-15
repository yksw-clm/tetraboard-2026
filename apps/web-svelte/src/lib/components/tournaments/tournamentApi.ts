import {
  avatarFramesHeader,
  tiedWinnerAvatarFrames,
  tournamentListSchema,
  tournamentControllerResponseSchema,
  tournamentParticipationSchema,
  type GameId,
} from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/legal-consent";
import { loadSession } from "#lib/client/session.svelte.ts";

export async function request(
  path: string,
  signal?: AbortSignal,
  headers?: HeadersInit,
  init?: RequestInit,
) {
  const response = await fetch("/api/tournaments" + path, {
    credentials: "same-origin",
    cache: "no-store",
    headers,
    ...init,
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
      : AbortSignal.timeout(10_000),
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
export function parseTournamentData<T>(schema: { parse: (value: unknown) => T }, body: unknown) {
  try {
    return schema.parse(body);
  } catch {
    throw new Error("大会情報の応答を確認できません。もう一度お試しください。");
  }
}
export async function readTournamentParticipation(
  id: number,
  signal: AbortSignal,
  controllerId?: string,
) {
  return parseTournamentData(
    tournamentParticipationSchema,
    await request(
      `/${id}/participation`,
      signal,
      controllerId ? { "X-Tournament-Controller": controllerId } : undefined,
    ),
  );
}
export function tournamentOperation(
  id: number,
  operation: "entries" | "queue" | "controller",
  method: "POST" | "PATCH" | "DELETE",
  body: unknown,
) {
  return request(
    `/${id}/${operation}`,
    undefined,
    {
      "Content-Type": "application/json",
      ...(method === "POST" ? { "X-Legal-Consent": legalVersion } : {}),
    },
    { method, body: JSON.stringify(body) },
  );
}
export async function claimTournamentController(
  id: number,
  body: {
    operationId: string;
    controllerId: string;
    takeover: boolean;
    expectedControllerVersion: number;
  },
) {
  return parseTournamentData(
    tournamentControllerResponseSchema,
    await tournamentOperation(id, "controller", "POST", body),
  );
}
