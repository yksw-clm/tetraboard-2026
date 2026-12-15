import { handleCpuActionRequest } from "./gomokuCpuAction.ts";

globalThis.addEventListener(
  "message",
  (event: MessageEvent<Parameters<typeof handleCpuActionRequest>[0]>) => {
    globalThis.postMessage(handleCpuActionRequest(event.data));
  },
);
