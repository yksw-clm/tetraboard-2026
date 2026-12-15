import {
  matchmakingStateSchema,
  fourReversiRatingSummarySchema,
  reversiRatingSummarySchema,
  shogiRatingSummarySchema,
  type MatchmakingGame,
  type RatedMatchmakingGame,
} from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/legal-consent";
import { loadSession, session } from "../session.svelte.ts";
async function accountRequest(path: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store" });
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  if (response.status === 401 && session.current.status === "signed-in") void loadSession();
  if (!response.ok) throw Error(body?.message ?? "通信に失敗しました。もう一度お試しください。");
  return body;
}
const api = (game: MatchmakingGame) => `/api/matchmaking/${game}`;
const waitingQuery = (game: MatchmakingGame) =>
  game === "four-reversi"
    ? "rated=1&waitingCount=1&estimate=1&previousMatch=1"
    : "waitingCount=1&estimate=1&previousMatch=1";
export type ObservedMatchmaking = ReturnType<typeof matchmakingStateSchema.parse> & {
  legacy?: true;
};

export async function readRatedAvailability(game: RatedMatchmakingGame, signal: AbortSignal) {
  return (
    matchmakingStateSchema.parse(
      await accountRequest(api(game), {
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      }),
    ).enabled === true
  );
}

export async function readMatchmaking(
  game: MatchmakingGame,
  controllerId: string,
  signal?: AbortSignal,
  legacy = false,
): Promise<ObservedMatchmaking> {
  const state = matchmakingStateSchema.parse(
    await accountRequest(
      `${api(game)}?controllerId=${encodeURIComponent(controllerId)}${legacy ? "" : `&${waitingQuery(game)}`}`,
      {
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
          : AbortSignal.timeout(10000),
      },
    ),
  );
  return legacy ? { ...state, legacy: true } : state;
}
export async function matchmakingOperation(
  game: MatchmakingGame,
  action: "join" | "heartbeat" | "cancel" | "takeover",
  input: { operationId: string; controllerId: string; version?: number },
  signal?: AbortSignal,
  legacy = false,
): Promise<ObservedMatchmaking> {
  const state = matchmakingStateSchema.parse(
    await accountRequest(`${api(game)}/${action}${legacy ? "" : `?${waitingQuery(game)}`}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Legal-Consent": legalVersion },
      body: JSON.stringify(input),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
        : AbortSignal.timeout(10000),
    }),
  );
  return legacy ? { ...state, legacy: true } : state;
}

const summaries = {
  "four-shogi": fourReversiRatingSummarySchema,
  "four-reversi": fourReversiRatingSummarySchema,
  reversi: reversiRatingSummarySchema,
  shogi: shogiRatingSummarySchema,
};
export async function readRatingSummary(game: RatedMatchmakingGame, signal: AbortSignal) {
  return summaries[game].parse(
    await accountRequest(`${api(game)}/rating`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    }),
  );
}
