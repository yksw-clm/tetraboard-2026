import { createCpuClient } from "./cpuClient";

export function createShogiCpuClient(loadMainThread = () => import("./shogiCpuAction")) {
  return createCpuClient(
    () => new Worker(new URL("./shogiCpuWorker.ts", import.meta.url), { type: "module" }),
    loadMainThread,
  );
}
