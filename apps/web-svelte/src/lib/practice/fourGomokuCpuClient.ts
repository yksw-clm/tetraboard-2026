import type { FourGomokuTypes } from "@tetraboard/four-gomoku/definition";
import { createStoneGameCpuClient } from "./stoneGameCpuClient.ts";

export function createFourGomokuCpuClient() {
  return createStoneGameCpuClient<"four-gomoku", FourGomokuTypes>(
    () => new Worker(new URL("./fourGomokuCpuWorker.ts", import.meta.url), { type: "module" }),
    () => import("./fourGomokuCpuAction.ts"),
  );
}
