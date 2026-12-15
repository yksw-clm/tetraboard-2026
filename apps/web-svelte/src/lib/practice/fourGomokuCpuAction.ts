import { fourGomokuDefinition, type FourGomokuTypes } from "@tetraboard/four-gomoku/definition";
import { createStoneGameCpuHandlers } from "./cpuFinishRequest.ts";

export const { handleCpuActionRequest, handleCpuRequest } = createStoneGameCpuHandlers<
  FourGomokuTypes,
  "four-gomoku"
>(fourGomokuDefinition, (state, humanSide) =>
  state.standings.some(({ color }) => color === humanSide),
);
