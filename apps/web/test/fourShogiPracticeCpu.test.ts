import { expect, test } from "bun:test";
import { chooseCpuAction, createInitialState } from "@tetraboard/four-shogi";
import { CpuChunkLoadError } from "../src/features/practice/cpuClient";
import { handleCpuActionRequest } from "../src/features/practice/fourShogiCpuAction";
import {
  createFourShogiCpuClient,
  type FourShogiCpuActionRequest,
  type FourShogiCpuActionResponse,
} from "../src/features/practice/fourShogiCpuClient";

const request: FourShogiCpuActionRequest = {
  game: "four-shogi",
  matchId: "practice",
  moveCount: 0,
  state: createInitialState({
    mode: "singles",
    players: { south: "south", west: "west", north: "north", east: "east" },
  }),
  level: 2,
};

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage?: (message: { data: FourShogiCpuActionResponse }) => void;
  onerror?: () => void;
  messages: FourShogiCpuActionRequest[] = [];
  terminated = false;

  constructor(
    readonly url: URL,
    readonly options: WorkerOptions,
  ) {
    FakeWorker.instances.push(this);
  }

  postMessage(message: FourShogiCpuActionRequest) {
    this.messages.push(message);
  }

  terminate() {
    this.terminated = true;
  }

  reply(data: FourShogiCpuActionResponse) {
    this.onmessage?.({ data });
  }
}

async function withWorker(worker: unknown, run: () => Promise<void>) {
  const original = globalThis.Worker;
  FakeWorker.instances = [];
  globalThis.Worker = worker as typeof Worker;
  try {
    await run();
  } finally {
    globalThis.Worker = original;
  }
}

test("CPUの両レベルで局IDと手数を保ち、同じエンジンの手を返す", () => {
  for (const level of [1, 2] as const) {
    const action = chooseCpuAction(request.state, level, () => 0.25);
    expect(handleCpuActionRequest({ ...request, level }, () => 0.25)).toEqual({
      matchId: request.matchId,
      moveCount: request.moveCount,
      action,
    });
  }
});

test("モジュールWorkerを遅延作成し、局IDと手数が一致する結果だけを採用する", async () => {
  await withWorker(FakeWorker, async () => {
    const client = createFourShogiCpuClient();
    expect(FakeWorker.instances).toHaveLength(0);
    const firstRequest = client.chooseCpuAction(request);
    const [worker] = FakeWorker.instances;
    expect(worker.options).toEqual({ type: "module" });
    expect(worker.url.pathname).toEndWith("/fourShogiCpuWorker.ts");
    expect(worker.messages).toEqual([request]);
    const response = handleCpuActionRequest(request);
    worker.reply({ ...response, matchId: "old", action: null });
    worker.reply({ ...response, moveCount: -1, action: null });
    worker.reply(response);
    expect(await firstRequest).toEqual(response.action);

    const next = { ...request, moveCount: 1 };
    const nextResult = client.chooseCpuAction(next);
    expect(FakeWorker.instances).toHaveLength(1);
    worker.reply({ ...response, action: null });
    worker.reply({ ...response, moveCount: 1 });
    expect(await nextResult).toEqual(response.action);
    client.dispose();
    expect(worker.terminated).toBe(true);
  });
});

test("やり直しや中止の後に届いた応答を捨てる", async () => {
  await withWorker(FakeWorker, async () => {
    const client = createFourShogiCpuClient();
    const first = client.chooseCpuAction(request);
    const next = { ...request, matchId: "rematch" };
    const second = client.chooseCpuAction(next);
    const [oldWorker, newWorker] = FakeWorker.instances;
    const response = handleCpuActionRequest(next);
    expect(await first).toBeNull();
    expect(oldWorker.terminated).toBe(true);
    oldWorker.reply({ ...response, action: null });
    newWorker.reply(response);
    expect(await second).toEqual(response.action);

    const abort = new AbortController();
    const third = client.chooseCpuAction(next, abort.signal);
    abort.abort();
    newWorker.reply(response);
    expect(await third).toBeNull();
    expect(newWorker.terminated).toBe(true);
    client.dispose();
  });
});

test("Workerが使えないときは両レベルでメインスレッドに切り替える", async () => {
  await withWorker(undefined, async () => {
    const client = createFourShogiCpuClient();
    expect(await client.chooseCpuAction(request)).toEqual(handleCpuActionRequest(request).action);
    const lv1 = { ...request, level: 1 as const };
    const random = Math.random;
    Math.random = () => 0.25;
    try {
      expect(await client.chooseCpuAction(lv1)).toEqual(handleCpuActionRequest(lv1).action);
    } finally {
      Math.random = random;
      client.dispose();
    }
  });
});

test("作成できたWorkerが読み込み時に失敗した場合も同じ手を返す", async () => {
  await withWorker(FakeWorker, async () => {
    const client = createFourShogiCpuClient();
    const result = client.chooseCpuAction(request);
    const [worker] = FakeWorker.instances;
    worker.onerror?.();
    expect(await result).toEqual(handleCpuActionRequest(request).action);
    expect(worker.terminated).toBe(true);
    client.dispose();
  });
});

test("Workerと代替チャンクの両方を取得できないと、読み込みエラーを返す", async () => {
  await withWorker(FakeWorker, async () => {
    const cause = new TypeError("Missing CPU chunk");
    const client = createFourShogiCpuClient(() => Promise.reject(cause));
    const result = client.chooseCpuAction(request);
    const [worker] = FakeWorker.instances;
    worker.onerror?.();
    const failure = await result.catch((error: unknown) => error);
    expect(worker.terminated).toBe(true);
    expect(failure).toBeInstanceOf(CpuChunkLoadError);
    expect((failure as CpuChunkLoadError).cause).toBe(cause);
    client.dispose();
  });
});

test("代替のCPU処理が失敗したときは再試行できる", async () => {
  await withWorker(undefined, async () => {
    const failure = new Error("CPUの着手に失敗");
    let attempts = 0;
    const client = createFourShogiCpuClient(async () => ({
      handleCpuActionRequest(input: typeof request) {
        if (++attempts === 1) throw failure;
        return handleCpuActionRequest(input);
      },
    }));
    try {
      await expect(client.chooseCpuAction(request)).rejects.toBe(failure);
      expect(await client.chooseCpuAction(request)).toEqual(handleCpuActionRequest(request).action);
    } finally {
      client.dispose();
    }
  });
});
