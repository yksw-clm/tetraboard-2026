import type { GomokuState } from "@tetraboard/gomoku";
import { gomokuDefinition, type GomokuTypes } from "@tetraboard/gomoku/definition";
import { createCpuActionHandler } from "./cpuActionRequest.ts";

export const handleCpuActionRequest = createCpuActionHandler(
  "gomoku",
  (state: GomokuState, level: GomokuTypes["cpuLevel"], random = Math.random) => {
    if (state.status === "finished") return null;
    return gomokuDefinition.cpu.chooseAction(state, state.turn, level, random);
  },
);
