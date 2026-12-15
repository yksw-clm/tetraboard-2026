import { fourReversiDefinition, type FourReversiTypes } from "@tetraboard/four-reversi/definition";
import { createStoneGameCpuHandlers } from "./cpuFinishRequest.ts";

export const { handleCpuActionRequest, handleCpuRequest } = createStoneGameCpuHandlers<
  FourReversiTypes,
  "four-reversi"
>(fourReversiDefinition, (state, humanSide) => state.eliminatedColors.includes(humanSide));
