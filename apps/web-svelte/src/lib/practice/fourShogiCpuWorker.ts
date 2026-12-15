import { handleCpuActionRequest } from "./fourShogiCpuAction.ts";

globalThis.addEventListener(
  "message",
  (event: MessageEvent<Parameters<typeof handleCpuActionRequest>[0]>) => {
    globalThis.postMessage(handleCpuActionRequest(event.data));
  },
);
