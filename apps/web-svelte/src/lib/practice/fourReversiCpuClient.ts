import type { FourReversiTypes } from "@tetraboard/four-reversi/definition";
import { createStoneGameCpuClient } from "./stoneGameCpuClient.ts";

export function createFourReversiCpuClient() {
  return createStoneGameCpuClient<"four-reversi", FourReversiTypes>(
    () => new Worker(new URL("./fourReversiCpuWorker.ts", import.meta.url), { type: "module" }),
    () => import("./fourReversiCpuAction.ts"),
  );
}
