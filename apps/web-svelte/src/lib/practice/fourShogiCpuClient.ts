import type { handleCpuActionRequest } from "./fourShogiCpuAction.ts";
import { createCpuClient } from "./cpuClient.ts";

export type FourShogiCpuActionRequest = Parameters<typeof handleCpuActionRequest>[0];
export type FourShogiCpuActionResponse = ReturnType<typeof handleCpuActionRequest>;

export function createFourShogiCpuClient(loadMainThread = () => import("./fourShogiCpuAction.ts")) {
  return createCpuClient(
    () => new Worker(new URL("./fourShogiCpuWorker.ts", import.meta.url), { type: "module" }),
    loadMainThread,
  );
}
