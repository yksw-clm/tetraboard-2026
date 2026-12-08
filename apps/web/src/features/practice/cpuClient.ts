import type { CpuActionResponse } from "./cpuActionRequest";

type CpuRequestIdentity = { matchId: string; moveCount: number };

type PendingRequest<Request, Response> = {
  request: Request;
  workerOnly: boolean;
  resolve: (response: Response | null) => void;
  reject: (reason: unknown) => void;
  removeAbortListener: () => void;
};

export class CpuChunkLoadError extends Error {}

export function createCpuRequestClient<
  Request extends CpuRequestIdentity,
  Response extends CpuRequestIdentity,
>(
  createWorker: () => Worker,
  loadMainThread: (request: Request) => Promise<() => Response> | null,
) {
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
      const load = loadMainThread(current.request);
      if (load === null) {
        takePending()?.resolve(null);
        return;
      }
      const handleRequest = await load.catch((cause: unknown) => {
        throw new CpuChunkLoadError("Could not load the practice CPU", { cause });
      });
      if (pending !== current) return;
      const response = handleRequest();
      takePending()?.resolve(response);
    } catch (error) {
      if (pending === current) takePending()?.reject(error);
    }
  }

  function fallback() {
    terminateWorker();
    if (pending?.workerOnly) {
      takePending()?.resolve(null);
      return;
    }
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
      ) {
        workerUnavailable = false;
        takePending()?.resolve(data);
      }
    };
    current.onerror = current.onmessageerror = () => {
      if (worker === current) fallback();
    };
    return current;
  }

  return {
    requestCpu(request: Request, signal?: AbortSignal, { workerOnly = false } = {}) {
      if (signal?.aborted) return Promise.resolve(null);
      cancelPending();
      return new Promise<Response | null>((resolve, reject) => {
        signal?.addEventListener("abort", cancelPending, { once: true });
        const current: Pending = {
          request,
          workerOnly,
          resolve,
          reject,
          removeAbortListener: () => signal?.removeEventListener("abort", cancelPending),
        };
        pending = current;
        if (workerUnavailable && !workerOnly) {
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
    async (request) => {
      const { handleCpuActionRequest } = await loadMainThread();
      return () => handleCpuActionRequest(request);
    },
  );
  return {
    async chooseCpuAction(request: Request, signal?: AbortSignal) {
      return (await requestCpu(request, signal))?.action ?? null;
    },
    dispose,
  };
}
