import { countCharacters, cpuPlayerAppearance, type MatchSummary } from "@tetraboard/protocol";
import { matchResultGroups } from "./matchSummaryPresentation.ts";
export function matchHistoryGroups(match: MatchSummary) {
  return matchResultGroups(match).map((group) => ({
    ...group,
    players: group.players.map((player) => ({
      player,
      cpu: player.kind === "cpu" ? cpuPlayerAppearance(player) : undefined,
      longName: countCharacters(player.name) > 7,
    })),
  }));
}
