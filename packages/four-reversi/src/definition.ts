import { defineGame } from "@tetraboard/game-contract";
import { fourReversiCatalog } from "./catalog";
import { fourReversiExternalCpu } from "./externalCpu";
import { chooseCpuMove } from "./cpu";
import { fourReversiRules, fourReversiReplay, type FourReversiTypes } from "./rules";
export type { FourReversiEvent, FourReversiTypes, FourReversiRejection } from "./rules";

export const fourReversiDefinition = defineGame<FourReversiTypes, "four-reversi">({
  catalog: fourReversiCatalog,
  rules: fourReversiRules,
  cpu: {
    external: fourReversiExternalCpu,
    chooseAction: (state, seat, level, random) => {
      if (state.turn !== seat) return null;
      const position = chooseCpuMove(state, level, random);
      return position === null ? null : { type: "placeStone", position };
    },
  },
  replay: fourReversiReplay,
});
