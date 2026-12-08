import { createCpuClient } from "./cpuClient";

export function createReversiCpuClient(loadMainThread = () => import("./reversiCpuAction")) {
  return createCpuClient(
    () => new Worker(new URL("./reversiCpuWorker.ts", import.meta.url), { type: "module" }),
    loadMainThread,
  );
}
