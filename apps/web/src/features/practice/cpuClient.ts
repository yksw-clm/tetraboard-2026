import type { CpuActionResponse } from "./cpuActionRequest";

type PendingAction<Request, Action> = {
  request: Request;
  resolve: (action: Action | null) => void;
  reject: (reason: unknown) => void;
  removeAbortListener: () => void;
};

export class CpuChunkLoadError extends Error {}

export function createCpuClient<Request extends { matchId: string; moveCount: number }, Action>(
  createWorker: () => Worker,
  loadMainThread: () => Promise<{
    handleCpuActionRequest: (request: Request) => CpuActionResponse<Action>;
  }>,
) {
  type Pending = PendingAction<Request, Action>;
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
      const { handleCpuActionRequest } = await loadMainThread().catch((cause: unknown) => {
        throw new CpuChunkLoadError("Could not load the practice CPU", { cause });
      });
      if (pending !== current) return;
      const { action } = handleCpuActionRequest(current.request);
      takePending()?.resolve(action);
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
    current.onmessage = ({ data }: MessageEvent<CpuActionResponse<Action>>) => {
      if (
        worker === current &&
        pending?.request.matchId === data.matchId &&
        pending.request.moveCount === data.moveCount
      )
        takePending()?.resolve(data.action);
    };
    current.onerror = current.onmessageerror = () => {
      if (worker === current) fallback();
    };
    return current;
  }

  return {
    chooseCpuAction(request: Request, signal?: AbortSignal) {
      if (signal?.aborted) return Promise.resolve(null);
      cancelPending();
      return new Promise<Action | null>((resolve, reject) => {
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
