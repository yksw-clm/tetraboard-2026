import { createCpuClient } from "./cpuClient.ts";

export function createReversiCpuClient(loadMainThread = () => import("./reversiCpuAction.ts")) {
  return createCpuClient(
    () => new Worker(new URL("./reversiCpuWorker.ts", import.meta.url), { type: "module" }),
    loadMainThread,
  );
}
