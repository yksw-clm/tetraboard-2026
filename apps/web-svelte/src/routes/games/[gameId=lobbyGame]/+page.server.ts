import { gameCatalog } from "@tetraboard/protocol/games";
import { lobbyMetadata } from "@tetraboard/protocol/lobby-metadata";
import { gameThemes } from "#lib/appTheme.ts";
import type { PageShell } from "#lib/pageShell.ts";
import { lobbyQuestions } from "#lib/server/lobbyQuestions.ts";
import type { PageServerLoad } from "./$types";

export const load = (({ params: { gameId: game } }) => ({
  game,
  content: lobbyMetadata[game],
  questions: lobbyQuestions[game],
  shell: {
    homeLabel: `TetraBoard ${gameCatalog[game].name}のロビー`,
    theme: gameThemes[game],
    initialNavigation: game,
    ownMain: true,
  } satisfies PageShell,
})) satisfies PageServerLoad;
