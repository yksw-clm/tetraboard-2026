import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { flushSync, mount, unmount } from "svelte";
import { session } from "../src/lib/client/session.svelte.ts";
import Page from "../src/routes/feedback/+page.svelte";

const original = globalThis.fetch;
const bitmap = Object.getOwnPropertyDescriptor(globalThis, "createImageBitmap");
const id = "00000000-0000-4000-8000-000000000012";
let target: HTMLDivElement;
let component: ReturnType<typeof mount>;
let result: ReturnType<typeof Promise.withResolvers<Response>>;
const requests: FormData[] = [];
let previous: typeof session.current;
async function waitFor(predicate: () => boolean) {
  for (let i = 0; i < 60 && !predicate(); i++) await Bun.sleep(5);
  expect(predicate()).toBe(true);
}
beforeEach(async () => {
  previous = session.current;
  session.current = { status: "signed-out" };
  target = document.createElement("div");
  document.body.append(target);
  requests.length = 0;
  result = Promise.withResolvers<Response>();
  globalThis.fetch = Object.assign(async (path: RequestInfo | URL, init?: RequestInit) => {
    expect(path).toBe("/api/feedback");
    expect(init).toMatchObject({ method: "POST", credentials: "same-origin", cache: "no-store" });
    requests.push(init!.body as FormData);
    return result.promise;
  }, original);
  component = mount(Page, { target });
  await waitFor(() => !!target.querySelector("form"));
});
afterEach(async () => {
  await unmount(component);
  target.remove();
  session.current = previous;
  globalThis.fetch = original;
  if (bitmap) Object.defineProperty(globalThis, "createImageBitmap", bitmap);
  else Reflect.deleteProperty(globalThis, "createImageBitmap");
  mock.restore();
});
function select(index: number, value: string) {
  const el = target.querySelectorAll("select")[index]!;
  el.value = value;
  flushSync(() => el.dispatchEvent(new Event("change", { bubbles: true })));
}
function fill(index: number, value: string) {
  const el = target.querySelectorAll("textarea")[index]!;
  el.value = value;
  flushSync(() => el.dispatchEvent(new Event("input", { bubbles: true })));
}
const alert = () => target.querySelector('[role="alert"]')?.textContent;
const submit = () =>
  flushSync(() => target.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
const input = () => JSON.parse(String(requests.at(-1)!.get("input")));
function signIn() {
  session.current = {
    status: "signed-in",
    user: {
      name: "太郎",
      isGuest: false,
      profileCompleted: true,
      nameCustomized: true,
      avatarUrl: null,
    },
  };
}

test("未ログインの不具合は文字数と必須項目を検査し、失敗後は同じ本文で再試行する", async () => {
  expect(target.querySelector("h1")?.textContent).toBe("不具合・ご意見");
  submit();
  expect(alert()).toContain("種別を選び");
  select(0, "bug");
  select(1, "reversi");
  for (const [index, limit] of [
    [0, 2000],
    [1, 500],
    [2, 1000],
  ] as const) {
    fill(index, "あ".repeat(limit + 1));
    submit();
    expect(alert()).toContain("種別を選び");
    fill(index, [" 🍀 ", " 期待 ", " 手順 "][index]!);
  }
  expect(requests).toHaveLength(0);
  expect(target.textContent).toContain("1/2,000文字");
  submit();
  expect(target.querySelector("form :enabled")).toBeNull();
  expect(target.querySelector('button[aria-busy="true"]')).not.toBeNull();
  expect(input()).toEqual({
    submissionId: expect.any(String),
    accountRequired: false,
    kind: "bug",
    game: "reversi",
    body: "🍀",
    expectation: "期待",
    steps: "手順",
    technical: {
      page: "feedback",
      game: "reversi",
      browser: navigator.userAgent.slice(0, 512),
      width: window.innerWidth,
      height: window.innerHeight,
      build: import.meta.env.VITE_APP_REVISION ?? "development",
    },
  });
  result.resolve(Response.json({ message: "受付停止中" }, { status: 503 }));
  await waitFor(() => !!alert());
  expect(alert()).toContain("受付停止中");
  expect(target.querySelector("textarea")?.value).toBe(" 🍀 ");
  signIn();
  result = Promise.withResolvers<Response>();
  submit();
  expect(requests[1]!.get("input")).toBe(requests[0]!.get("input"));
  result.resolve(Response.json({ id }));
  await waitFor(() => !!target.querySelector('[role="status"]'));
  expect(target.textContent).toContain("受付番号：" + id);
  flushSync(() => target.querySelector("button")!.click());
  expect(target.querySelector("textarea")?.value).toBe("");
  expect(target.querySelectorAll("select")[1]?.value).toBe("all");
});

test("登録者は技術情報を外せる。要望に変えると再現手順も送らない", async () => {
  signIn();
  select(0, "bug");
  fill(0, "内容");
  fill(2, "手順");
  flushSync(() => target.querySelector<HTMLInputElement>('[type="checkbox"]')!.click());
  submit();
  expect(input()).toMatchObject({ accountRequired: true, technical: null, steps: "手順" });
  result.resolve(new Response("", { status: 500 }));
  await waitFor(() => !!alert());
  select(0, "request");
  expect(target.querySelector("textarea")?.placeholder).toContain("欲しい機能");
  submit();
  expect(input()).toMatchObject({
    accountRequired: true,
    kind: "request",
    technical: null,
    steps: "",
  });
  expect(input().submissionId).not.toBe(JSON.parse(String(requests[0]!.get("input"))).submissionId);
});

function attach(type: string, size = 1) {
  const el = target.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(el, "files", {
    configurable: true,
    value: [new File([new Uint8Array(size)], "a", { type })],
  });
  flushSync(() => el.dispatchEvent(new Event("change", { bubbles: true })));
}
test("画像は種類・元サイズ・画素数・変換後サイズを検査し、縮小したWebPを取り消し、再添付できる", async () => {
  for (const [type, size] of [
    ["image/gif", 1],
    ["image/png", 0],
    ["image/jpeg", 5 * 1024 * 1024 + 1],
  ] as const) {
    attach(type, size);
    await waitFor(() => !!alert());
    expect(alert()).toContain("5MB以下のJPEG・PNG・WebP画像を選んでください。");
  }
  const close = mock(() => {});
  let width = 50000;
  globalThis.createImageBitmap = mock(async () => ({ width, height: 1000, close }) as ImageBitmap);
  attach("image/webp");
  await waitFor(() => !!alert());
  expect(alert()).toContain("画像が大きすぎます");
  width = 2000;
  const canvas = document.createElement("canvas");
  const drawImage = mock(() => {});
  const pixels = {} as ImageData;
  spyOn(canvas, "getContext").mockReturnValue({
    drawImage,
    getImageData: () => pixels,
  } as unknown as CanvasRenderingContext2D);
  const create = document.createElement.bind(document);
  spyOn(document, "createElement").mockImplementation((tag: string) =>
    tag === "canvas" ? canvas : create(tag),
  );
  const encoder = await import("../src/lib/client/images/webpEncoder.ts");
  const encode = spyOn(encoder, "encodeWebp")
    .mockResolvedValueOnce(new Blob([new Uint8Array(1024 * 1024 + 1)]))
    .mockResolvedValue(new Blob(["converted"], { type: "image/webp" }));
  attach("image/png");
  await waitFor(() => !!alert());
  expect(alert()).toContain("変換後の画像が1MBを超えています");
  attach("image/jpeg");
  await waitFor(() => !!target.querySelector("img"));
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 800);
  expect(encode).toHaveBeenCalledWith(pixels);
  const revoke = spyOn(URL, "revokeObjectURL");
  const url = target.querySelector("img")!.src;
  flushSync(() => target.querySelector<HTMLButtonElement>('form button[type="button"]')!.click());
  expect(target.querySelector("img")).toBeNull();
  expect(revoke).toHaveBeenCalledWith(url);
  attach("image/webp");
  await waitFor(() => !!target.querySelector("img"));
  expect(close).toHaveBeenCalledTimes(4);
  select(0, "opinion");
  fill(0, "意見");
  submit();
  const file = requests[0]!.get("attachment") as File;
  expect(file.name).toBe("screenshot.webp");
  expect(file.type).toBe("image/webp");
  expect(await file.text()).toBe("converted");
  result.resolve(Response.json({ id }));
  await waitFor(() => !!target.querySelector('[role="status"]'));
  expect(revoke).toHaveBeenCalledTimes(2);
});
