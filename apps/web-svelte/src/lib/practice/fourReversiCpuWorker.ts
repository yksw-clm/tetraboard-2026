import { handleCpuRequest } from "./fourReversiCpuAction.ts";

globalThis.addEventListener(
  "message",
  (event: MessageEvent<Parameters<typeof handleCpuRequest>[0]>) => {
    globalThis.postMessage(handleCpuRequest(event.data));
  },
);
