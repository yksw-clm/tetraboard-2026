import { ratedMatchmakingRules } from "@tetraboard/protocol";
import { defaultGameId } from "@tetraboard/protocol/games";
import type { PageShell } from "#lib/pageShell.ts";

export const load = () => ({
  placements: Object.fromEntries(
    Object.entries(ratedMatchmakingRules).map(([game, rule]) => [game, rule.placementGames]),
  ),
  shell: {
    homeLabel: "TetraBoard 総合ロビー",
    background: "lobby",
    initialNavigation: defaultGameId,
    ownMain: true,
  } satisfies PageShell,
});
