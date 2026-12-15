import { gameThemes } from "#lib/appTheme.ts";
import type { PageShell } from "#lib/pageShell.ts";

export const load = () => ({
  shell: {
    homeLabel: "TetraBoard ホーム",
    theme: gameThemes["four-shogi"],
    initialNavigation: "four-shogi",
    ownMain: true,
  } satisfies PageShell,
});
