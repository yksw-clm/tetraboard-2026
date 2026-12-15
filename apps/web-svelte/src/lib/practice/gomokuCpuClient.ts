import { createCpuClient } from "./cpuClient.ts";

export function createGomokuCpuClient(loadMainThread = () => import("./gomokuCpuAction.ts")) {
  return createCpuClient(
    () => new Worker(new URL("./gomokuCpuWorker.ts", import.meta.url), { type: "module" }),
    loadMainThread,
  );
}
