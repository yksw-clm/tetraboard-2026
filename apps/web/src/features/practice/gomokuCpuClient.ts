import { createCpuClient } from "./cpuClient";

export function createGomokuCpuClient(loadMainThread = () => import("./gomokuCpuAction")) {
  return createCpuClient(
    () => new Worker(new URL("./gomokuCpuWorker.ts", import.meta.url), { type: "module" }),
    loadMainThread,
  );
}
