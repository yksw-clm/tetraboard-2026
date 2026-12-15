import type { CpuActionResponse } from "./cpuActionRequest.ts";

type CpuRequestIdentity = { matchId: string; moveCount: number };

type PendingRequest<Request, Response> = {
  request: Request;
  resolve: (response: Response | null) => void;
  reject: (reason: unknown) => void;
  removeAbortListener: () => void;
};

export class CpuChunkLoadError extends Error {}

export function createCpuRequestClient<
  Request extends CpuRequestIdentity,
  Response extends CpuRequestIdentity,
>(createWorker: () => Worker, loadMainThread: () => Promise<(request: Request) => Response>) {
  type Pending = PendingRequest<Request, Response>;
  let worker: Worker | null = null;
  let workerUnavailable = false;
  let pending: Pending | null = null;

  function takePending() {
    const current = pending;
    pending = null;
    current?.removeAbortListener();
    return current;
  }

  function terminateWorker() {
    worker?.terminate();
    worker = null;
  }

  function cancelPending() {
    if (!pending) return;
    terminateWorker();
    takePending()?.resolve(null);
  }

  async function runOnMainThread(current: Pending) {
    try {
      const handleRequest = await loadMainThread().catch((cause: unknown) => {
        throw new CpuChunkLoadError("Could not load the practice CPU", { cause });
      });
      if (pending !== current) return;
      const response = handleRequest(current.request);
      takePending()?.resolve(response);
    } catch (error) {
      if (pending === current) takePending()?.reject(error);
    }
  }

  function fallback() {
    terminateWorker();
    workerUnavailable = true;
    if (pending) void runOnMainThread(pending);
  }

  function startWorker() {
    const current = createWorker();
    current.onmessage = ({ data }: MessageEvent<Response>) => {
      if (
        worker === current &&
        pending?.request.matchId === data.matchId &&
        pending.request.moveCount === data.moveCount
      )
        takePending()?.resolve(data);
    };
    current.onerror = current.onmessageerror = () => {
      if (worker === current) fallback();
    };
    return current;
  }

  return {
    requestCpu(request: Request, signal?: AbortSignal) {
      if (signal?.aborted) return Promise.resolve(null);
      cancelPending();
      return new Promise<Response | null>((resolve, reject) => {
        signal?.addEventListener("abort", cancelPending, { once: true });
        const current: Pending = {
          request,
          resolve,
          reject,
          removeAbortListener: () => signal?.removeEventListener("abort", cancelPending),
        };
        pending = current;
        if (workerUnavailable) {
          void runOnMainThread(current);
          return;
        }
        try {
          worker ??= startWorker();
          worker.postMessage(request);
        } catch {
          fallback();
        }
      });
    },
    dispose() {
      cancelPending();
      terminateWorker();
    },
  };
}

export function createCpuClient<Request extends CpuRequestIdentity, Action>(
  createWorker: () => Worker,
  loadMainThread: () => Promise<{
    handleCpuActionRequest: (request: Request) => CpuActionResponse<Action>;
  }>,
) {
  const { requestCpu, dispose } = createCpuRequestClient<Request, CpuActionResponse<Action>>(
    createWorker,
    async () => (await loadMainThread()).handleCpuActionRequest,
  );
  return {
    async chooseCpuAction(request: Request, signal?: AbortSignal) {
      return (await requestCpu(request, signal))?.action ?? null;
    },
    dispose,
  };
}
