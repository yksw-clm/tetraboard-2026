import { defineGame } from "@tetraboard/game-contract";
import { shogiCatalog } from "./catalog";
import { shogiExternalCpu } from "./externalCpu";
import { chooseCpuAction } from "./cpu";
import { declarationStatus } from "./index";
import { shogiRules, shogiReplay, type ShogiTypes } from "./rules";
export type { ShogiEvent, ShogiTypes, ShogiGameAction } from "./rules";
export { usiMove, createShogiAiRequest } from "./externalCpu";

export const shogiDefinition = defineGame<ShogiTypes, "shogi">({
  catalog: shogiCatalog,
  rules: shogiRules,
  cpu: {
    external: shogiExternalCpu,
    chooseAction: (state, seat, level, random, history) => {
      if (state.status !== "playing" || state.turn !== seat) return null;
      const declaration = declarationStatus(state, seat);
      return declaration.eligible && declaration.outcome === "win"
        ? { type: "declaration" }
        : chooseCpuAction(state, level, random, history);
    },
  },
  replay: shogiReplay,
});
