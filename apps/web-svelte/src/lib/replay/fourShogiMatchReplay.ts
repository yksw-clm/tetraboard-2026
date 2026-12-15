import {
  getMatchReplayContract,
  getPublicMatchReplayContract,
  fourShogiPublicStateSchema,
  type ReplayFourShogiMatch,
} from "@tetraboard/protocol";
import { getFourShogiDisplayReplayRules, type FourShogiReplayFrame } from "./fourShogiReplayV1.ts";
import { replayDataEqual } from "./replayDataEqual.ts";
import { fetchEventReplay } from "./fetchEventReplay.ts";
export function fetchFourShogiMatchReplay(
  match: ReplayFourShogiMatch,
  signal: AbortSignal,
): Promise<FourShogiReplayFrame[]> {
  const contract = match.selfPlayerId ? getMatchReplayContract : getPublicMatchReplayContract;
  return fetchEventReplay({
    signal,
    path: (cursor) => `/api${contract.pathFor(match.id)}${cursor ? `?cursor=${cursor}` : ""}`,
    parsePage: (value) => {
      const page = getMatchReplayContract.response.options[0].parse(value);
      if (
        page.matchId !== match.id ||
        page.rulesVersion !== match.replay.rulesVersion ||
        page.eventCount !== match.replay.eventCount
      )
        throw new Error("Saved replay identity mismatch");
      return page;
    },
    validateInitial: (initial) => replayDataEqual(initial, match.replay.initial),
    rules: getFourShogiDisplayReplayRules(
      match.replay.rulesVersion,
      match.game.result.reason,
      new Map(match.participants.map(({ side, kind }) => [side, kind])),
    ),
    finalGame: fourShogiPublicStateSchema.parse(match.game),
  });
}
