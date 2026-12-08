import { defineGame } from "@tetraboard/game-contract";
import { reversiCatalog } from "./catalog";
import { chooseCpuMove } from "./cpu";
import { reversiRules, reversiReplay, type ReversiTypes } from "./rules";
export type { ReversiEvent, ReversiTypes, ReversiRejection } from "./rules";

export const reversiDefinition = defineGame<ReversiTypes, "reversi">({
  catalog: reversiCatalog,
  rules: reversiRules,
  cpu: {
    chooseAction: (state, seat, level, random) => {
      if (state.turn !== seat) return null;
      const position = chooseCpuMove(state, level, random);
      return position === null ? null : { type: "placeStone", position };
    },
  },
  replay: reversiReplay,
});
