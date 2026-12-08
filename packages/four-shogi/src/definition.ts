import { defineGame } from "@tetraboard/game-contract";
import { fourShogiCatalog } from "./catalog";
import { chooseCpuAction } from "./cpu";
import { fourShogiExternalCpu } from "./externalCpu";
import { fourShogiRules, type FourShogiTypes } from "./rules";

export type { FourShogiGameAction, FourShogiTypes } from "./rules";

export const fourShogiDefinition = defineGame<FourShogiTypes, "four-shogi">({
  catalog: fourShogiCatalog,
  rules: fourShogiRules,
  cpu: {
    external: fourShogiExternalCpu,
    chooseAction: (state, seat, level, random, history) => {
      if (state.status !== "playing" || state.turn !== seat) return null;
      return chooseCpuAction(state, level, random, history);
    },
  },
  replay: (initial, events) => {
    let state = fourShogiRules.createInitialState(initial);
    return events.map((event) => {
      const result =
        event.type === "eliminate"
          ? { ok: true as const, ...fourShogiRules.eliminateSeat(state, event.side, event.reason) }
          : fourShogiRules.applyAction(
              state,
              event.side,
              event.type === "action" ? event.action : event,
            );
      if (!result.ok) throw new Error(`Invalid FourShogi replay action: ${result.reason.type}`);
      state = result.state;
      return state;
    });
  },
});
