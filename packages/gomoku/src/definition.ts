import { defineGame } from "@tetraboard/game-contract";
import { gomokuCatalog } from "./catalog";
import { chooseCpuMove } from "./cpu";
import { gomokuRules, gomokuReplay, type GomokuTypes } from "./rules";
export type { GomokuEvent, GomokuTypes, GomokuRejection } from "./rules";

export const gomokuDefinition = defineGame<GomokuTypes, "gomoku">({
  catalog: gomokuCatalog,
  rules: gomokuRules,
  cpu: {
    chooseAction: (state, seat, level, random) => {
      if (state.turn !== seat) return null;
      const position = chooseCpuMove(state, level, random);
      return position === null ? null : { type: "placeStone", position };
    },
  },
  replay: gomokuReplay,
});
