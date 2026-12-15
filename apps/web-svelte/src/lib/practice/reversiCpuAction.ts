import type { ReversiState } from "@tetraboard/reversi";
import { reversiDefinition, type ReversiTypes } from "@tetraboard/reversi/definition";
import { createCpuActionHandler } from "./cpuActionRequest.ts";

export const handleCpuActionRequest = createCpuActionHandler(
  "reversi",
  (state: ReversiState, level: ReversiTypes["cpuLevel"], random = Math.random) => {
    if (state.status === "finished") return null;
    return reversiDefinition.cpu.chooseAction(state, state.turn, level, random);
  },
);
