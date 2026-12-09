import { expect, spyOn, test } from "bun:test";
import { createFetchStore } from "../src/shared/fetchStore";

test("取得を合流し、再取得中と同じ結果が返った後も前の参照を保つ", async () => {
  const store = createFetchStore<{ count: number }>("viewer");
  let notifications = 0;
  store.subscribe(() => notifications++);
  const first = { count: 1 };
  await store.load(async () => first);
  const snapshot = store.getSnapshot();

  const response = Promise.withResolvers<{ count: number }>();
  const read = store.load(() => response.promise);
  expect(store.load(async () => ({ count: 9 }))).toBe(read);
  expect(store.getSnapshot()).toBe(snapshot);
  response.resolve({ count: 1 });
  await read;
  expect(store.getSnapshot()).toBe(snapshot);
  expect(store.getSnapshot().data).toBe(first);
  expect(notifications).toBe(1);
});

test("成功した応答から期間がたつまで再取得せず、失敗時も値を保持する", async () => {
  const now = spyOn(Date, "now");
  try {
    now.mockReturnValue(1_000);
    const store = createFetchStore<number>("viewer");
    await store.load(async () => 1);
    let calls = 0;
    const fail = async () => {
      calls++;
      throw new Error("取得失敗");
    };
    now.mockReturnValue(1_029);
    await store.load(fail, 30);
    expect(calls).toBe(0);
    now.mockReturnValue(1_030);
    await store.load(fail, 30);
    expect(calls).toBe(1);
    expect(store.getSnapshot()).toEqual({ data: 1, loading: false, error: true });
    await store.load(async () => 2, 30);
    expect(store.getSnapshot()).toEqual({ data: 2, loading: false, error: false });
  } finally {
    now.mockRestore();
  }
});

test("本人の区切りを破棄したら進行中の取得を中止し、旧応答を使わない", async () => {
  const previous = createFetchStore<number>("previous");
  await previous.load(async () => 1);
  const response = Promise.withResolvers<number>();
  const request = previous.load((signal) => {
    signal.addEventListener("abort", () => response.resolve(2));
    return response.promise;
  });
  previous.reset();
  const next = createFetchStore<number>("next");
  expect(next.getSnapshot().data).toBeNull();
  await request;
  expect(previous.getSnapshot().data).toBeNull();
  await next.load(async () => 3, 60_000);
  expect(next.getSnapshot().data).toBe(3);
});
