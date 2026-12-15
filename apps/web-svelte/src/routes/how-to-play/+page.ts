import { defaultGameId } from "@tetraboard/protocol/games";
import type { PageShell } from "#lib/pageShell.ts";

export const load = () => ({
  shell: {
    homeLabel: "TetraBoard ホーム",
    background: "page",
    initialNavigation: defaultGameId,
    ownMain: true,
  } satisfies PageShell,
});
