import type { RequestEvent } from "@sveltejs/kit";
import { defaultGameId } from "@tetraboard/protocol/games";
import { gameThemes } from "../appTheme.ts";
import type { PageShell } from "../pageShell.ts";

export function loadLegalPage({ setHeaders }: Pick<RequestEvent, "setHeaders">) {
  setHeaders({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, follow" });
  return {
    shell: {
      homeLabel: "TetraBoard ロビー",
      theme: gameThemes[defaultGameId],
      background: "lobby",
    } satisfies PageShell,
  };
}
