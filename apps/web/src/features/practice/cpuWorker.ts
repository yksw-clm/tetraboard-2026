import { handleCpuActionRequest, type CpuActionRequest } from "./cpuActionRequest";

globalThis.addEventListener("message", (event: MessageEvent<CpuActionRequest>) => {
  globalThis.postMessage(handleCpuActionRequest(event.data));
});
