import { defineGame } from "@tetraboard/game-contract";
import { fourGomokuCatalog } from "./catalog";
import { chooseCpuMove } from "./cpu";
import { fourGomokuRules, fourGomokuReplay, type FourGomokuTypes } from "./rules";
export type {
  FourGomokuEvent,
  FourGomokuTypes,
  FourGomokuRejection,
  FourGomokuAction,
} from "./rules";

export const fourGomokuDefinition = defineGame<FourGomokuTypes, "four-gomoku">({
  catalog: fourGomokuCatalog,
  rules: fourGomokuRules,
  cpu: {
    chooseAction: (state, seat, level, random) => {
      if (state.turn !== seat) return null;
      const position = chooseCpuMove(state, level, random);
      return position === null ? null : { type: "placeStone", position };
    },
  },
  replay: fourGomokuReplay,
});
