import { createCpuClient } from "./cpuClient.ts";

export function createShogiCpuClient(loadMainThread = () => import("./shogiCpuAction.ts")) {
  return createCpuClient(
    () => new Worker(new URL("./shogiCpuWorker.ts", import.meta.url), { type: "module" }),
    loadMainThread,
  );
}
