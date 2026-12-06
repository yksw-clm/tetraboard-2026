import { profileHeaderMetadataUrl } from "@tetraboard/protocol/profile-header";
import { afterEach, expect, spyOn, test } from "bun:test";
import { StrictMode } from "react";
import { useProfileHeader } from "../src/features/profileHeader/useProfileHeader";
import { act, clock, flush, renderHook, requests } from "./harness";

const profileId = "10000000-0000-4000-8000-000000000001";
const metadataUrl = profileHeaderMetadataUrl(profileId);
const first = `${metadataUrl}/20000000-0000-4000-8000-000000000002`;
const second = `${metadataUrl}/30000000-0000-4000-8000-000000000003`;
const metadata = () => requests.filter(({ url }) => url === metadataUrl);
const files = () => requests.filter(({ url }) => url === first || url === second);
const visibilityProperty = Object.getOwnPropertyDescriptor(document, "visibilityState");

function visibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { configurable: true, value });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}

afterEach(() => {
  if (visibilityProperty) Object.defineProperty(document, "visibilityState", visibilityProperty);
  else Reflect.deleteProperty(document, "visibilityState");
});

function mount() {
  return renderHook(() => useProfileHeader(profileId, "viewer"), undefined);
}

async function deliverImage(imageUrl = first) {
  metadata().at(-1)!.respond({ imageUrl });
  await flush();
  files().at(-1)!.respond("image", 200, { "Content-Type": "image/webp" });
  await flush();
}

test("通常のタブ復帰で表示を保ち、同じ世代は再取得せず45秒と60秒の起点を更新する", async () => {
  const hook = mount();
  await deliverImage();
  const src = hook.current.src;
  expect(src).toStartWith("blob:");

  clock.advance(10_000);
  visibility("hidden");
  clock.advance(30_000);
  expect(metadata()).toHaveLength(1);
  visibility("visible");
  expect(hook.current.src).toBe(src);
  clock.advance(0);
  expect(metadata()).toHaveLength(2);
  expect(hook.current.src).toBe(src);
  clock.advance(8_000);
  metadata()[1]!.respond({ imageUrl: first });
  await flush();
  expect(files()).toHaveLength(1);
  expect(hook.current.src).toBe(src);

  clock.advance(36_999);
  expect(metadata()).toHaveLength(2);
  clock.advance(1);
  expect(metadata()).toHaveLength(3);
  clock.advance(14_999);
  expect(hook.current.src).toBe(src);
  clock.advance(1);
  expect(hook.current.src).toBeUndefined();
  expect(metadata()[2]!.init.signal?.aborted).toBe(true);
});

test.each([false, true])(
  "復帰時と照会結果の採用時に期限を確認する（時計巻き戻し後=%s）",
  async (rollback) => {
    const hook = mount();
    await deliverImage();
    const src = hook.current.src;
    expect(src).toStartWith("blob:");
    visibility("hidden");
    // タイマーが未実行のまま60秒を経過する場合を再現します。
    clock.now = rollback ? 60_001 : 59_998;
    const wall = Date.now();
    const dateNow = spyOn(Date, "now").mockReturnValue(rollback ? wall - 120_000 : wall);
    try {
      visibility("visible");
      expect(hook.current.src).toBe(rollback ? undefined : src);
      clock.advance(0);
      clock.now = 60_001;
      metadata()[1]!.respond({ imageUrl: first });
      await flush();
      expect(hook.current.src).toBeUndefined();
      expect(files()).toHaveLength(2);
      files()[1]!.respond("image", 200, { "Content-Type": "image/webp" });
      await flush();
      expect(hook.current.src).toStartWith("blob:");
      expect(hook.current.src).not.toBe(src);
    } finally {
      dateNow.mockRestore();
    }
  },
);

test.each(["非公開", "通信失敗"])("復帰後の%sを確認した時点で表示を解除する", async (status) => {
  const hook = mount();
  await deliverImage();
  const src = hook.current.src;
  expect(src).toStartWith("blob:");
  act(() => window.dispatchEvent(new Event("focus")));
  clock.advance(0);
  expect(hook.current.src).toBe(src);
  if (status === "非公開") metadata()[1]!.respond({ imageUrl: null });
  else metadata()[1]!.reject();
  await flush();
  expect(hook.current.src).toBeUndefined();
  expect(files()).toHaveLength(1);
});

test("StrictModeと再接続、世代切替、明示更新、アンマウントで取得とURLの所有権を切り替える", async () => {
  const revoke = spyOn(URL, "revokeObjectURL");
  const hook = renderHook(
    () => useProfileHeader(profileId, "viewer"),
    undefined,
    (child) => <StrictMode>{child}</StrictMode>,
  );
  try {
    expect(metadata()).toHaveLength(2);
    expect(metadata()[0]!.init.signal?.aborted).toBe(true);
    await deliverImage();
    const original = hook.current.src!;
    expect(original).toStartWith("blob:");
    act(() => window.dispatchEvent(new Event("offline")));
    expect(hook.current.src).toBeUndefined();
    expect(revoke).toHaveBeenCalledWith(original);
    act(() => window.dispatchEvent(new Event("online")));
    expect(hook.current.src).toBeUndefined();
    await deliverImage();
    const reconnected = hook.current.src!;
    expect(reconnected).toStartWith("blob:");
    expect(reconnected).not.toBe(original);

    clock.advance(45_000);
    metadata().at(-1)!.respond({ imageUrl: second });
    await flush();
    expect(hook.current.src).toBeUndefined();
    expect(revoke).toHaveBeenCalledWith(reconnected);
    expect(files().at(-1)!.url).toBe(second);
    files().at(-1)!.respond("image", 200, { "Content-Type": "image/webp" });
    await flush();
    const swapped = hook.current.src!;
    expect(swapped).toStartWith("blob:");

    act(() => hook.current.refresh());
    expect(hook.current.src).toBeUndefined();
    expect(revoke).toHaveBeenCalledWith(swapped);
    await deliverImage(second);
    const refreshed = hook.current.src!;
    expect(refreshed).toStartWith("blob:");
    hook.unmount();
    expect(revoke.mock.calls).toEqual([[original], [reconnected], [swapped], [refreshed]]);
  } finally {
    revoke.mockRestore();
  }
});

test("画像応答の本文を読み込み中に非表示化した場合は遅着でURLを作らない", async () => {
  const originalFetch = fetch;
  const pendingBlob = Promise.withResolvers<Blob>();
  const readBlob = Promise.withResolvers<void>();
  const intercept = async (...args: Parameters<typeof fetch>) => {
    const response = await originalFetch(...args);
    if (args[0] === first) {
      response.blob = () => {
        readBlob.resolve();
        return pendingBlob.promise;
      };
    }
    return response;
  };
  const mockFetch = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(intercept, { preconnect: originalFetch.preconnect }),
  );
  const create = spyOn(URL, "createObjectURL");
  try {
    const hook = mount();
    metadata()[0]!.respond({ imageUrl: first });
    await flush();
    files()[0]!.respond("image", 200, { "Content-Type": "image/webp" });
    await readBlob.promise;
    visibility("hidden");
    expect(files()[0]!.init.signal?.aborted).toBe(true);
    pendingBlob.resolve(new Blob(["image"], { type: "image/webp" }));
    await flush();
    expect(hook.current.src).toBeUndefined();
    expect(create).not.toHaveBeenCalled();
  } finally {
    mockFetch.mockRestore();
    create.mockRestore();
  }
});
