/// <reference types="@sveltejs/kit" />
import { mock, test, expect, beforeEach, afterEach } from "bun:test";
import { flushSync, mount, unmount } from "svelte";
import { session } from "../src/lib/client/session.svelte.ts";
const page = {
  url: new URL("https://tetraboard.net/posts"),
  state: {} as Record<string, unknown>,
};
const goto = mock(async (path: string, options: { state?: Record<string, unknown> }) => {
  page.url = new URL(path, page.url);
  page.state = options?.state ?? {};
});
mock.module("$app/state", () => ({ page, navigating: {} }));
mock.module("$app/navigation", () => ({ goto, refreshAll: async () => {} }));
const { default: BoardPage } = await import("../src/lib/components/posts/BoardPage.svelte");
const original = globalThis.fetch;
let target: HTMLDivElement;
let component: ReturnType<typeof mount>;
const id = "12345678-1234-4234-8234-123456789012";
const second = "12345678-1234-4234-8234-123456789013";
const cursor = "100:" + id;
const base = {
  acceptingPosts: true,
  postingStopped: false,
  availableAtMs: 0,
  serverTimeMs: 1000,
  nextCursor: null,
};
const entry = {
  author: { name: "花子", avatarUrl: null, profileTarget: null },
  text: "最初の本文",
  own: false,
  liked: false,
  likeCount: 3,
  postedAtMs: 100,
};
const post = {
  ...entry,
  id,
  publicNumber: 12,
  gameId: "shogi",
  status: "published",
  replyCount: 1,
};
const reply = { ...entry, id: second, text: "返信", postedAtMs: 200 };
let own = false;
let deleted = false;
let fail = false;
const requests: { path: string; method: string; body?: BodyInit | null }[] = [];
beforeEach(() => {
  target = document.createElement("div");
  document.body.append(target);
  page.url = new URL("https://tetraboard.net/posts");
  page.state = {};
  goto.mockClear();
  requests.length = 0;
  own = deleted = fail = false;
  session.current = {
    status: "signed-in",
    user: {
      name: "花子",
      nameCustomized: true,
      avatarUrl: null,
      profileCompleted: true,
      isGuest: false,
      profileId: "p",
    },
  };
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    requests.push({ path, method, body: init?.body });
    if (fail) return Response.json({ message: "操作できません。" }, { status: 403 });
    if (path.endsWith("/like"))
      return Response.json({ liked: method === "PUT", likeCount: method === "PUT" ? 4 : 3 });
    if (path.endsWith("/reports")) return Response.json({ message: "通報を受け付けました。" });
    if (method === "DELETE") {
      deleted = true;
      return new Response(null, { status: 204 });
    }
    if (deleted)
      return Response.json({
        ...base,
        post: {
          status: "deleted",
          id,
          publicNumber: 12,
          gameId: "shogi",
          postedAtMs: 100,
          replyCount: 1,
        },
        replies: [reply],
      });
    if (path.includes("/replies?"))
      return Response.json({
        replies: [
          reply,
          {
            ...reply,
            id: "12345678-1234-4234-8234-123456789014",
            text: "次の返信",
            postedAtMs: 300,
          },
        ],
        nextCursor: null,
      });
    if (path.includes("/12?"))
      return Response.json({
        ...base,
        post: { ...post, own },
        replies: [reply],
        nextCursor: cursor,
      });
    if (path.includes("before="))
      return Response.json({
        ...base,
        posts: [post, { ...post, id: second, publicNumber: 11, text: "次の本文" }],
      });
    return Response.json({ ...base, posts: [{ ...post, own }], nextCursor: cursor });
  }, original);
});
afterEach(async () => {
  await unmount(component);
  target.remove();
  globalThis.fetch = original;
  session.current = { status: "signed-out" };
});
async function waitFor(test: () => boolean) {
  for (let i = 0; i < 100 && !test(); i++) await Bun.sleep(5);
  expect(test()).toBe(true);
}
function button(label: string) {
  return [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
}
function heart() {
  return target.querySelector<HTMLButtonElement>('[aria-label="いいね"]')!;
}
async function show(number: number | null = null) {
  component = mount(BoardPage, {
    target,
    props: {
      data: { number, game: null, initial: null, origin: page.url.origin, indexable: true },
    },
  });
  flushSync();
  await waitFor(() => !!heart() && !heart().hasAttribute("aria-disabled"));
}
test("いいねの追加・解除と失敗時の復元", async () => {
  await show();
  for (const method of ["PUT", "DELETE"]) {
    heart().click();
    await waitFor(
      () => requests.at(-1)?.method === method && !heart().hasAttribute("aria-disabled"),
    );
    expect(requests.at(-1)).toMatchObject({
      path: "/api/posts/" + id + "/like",
      method,
      body: undefined,
    });
    expect(heart().getAttribute("aria-pressed")).toBe(String(method === "PUT"));
    expect(heart().textContent?.trim()).toBe(method === "PUT" ? "4" : "3");
  }
  fail = true;
  heart().click();
  await waitFor(() => !!target.querySelector('[role="alert"]'));
  expect(target.textContent).toContain("操作できません。");
  expect(heart().textContent?.trim()).toBe("3");
});
test("通報理由を送信し応答を表示する", async () => {
  await show();
  button("通報").click();
  await waitFor(() => !!button("通報する"));
  expect(button("通報する").disabled).toBe(true);
  target.querySelector<HTMLInputElement>('input[value="spam"]')!.click();
  flushSync();
  button("通報する").click();
  await waitFor(() => !!target.querySelector('[role="status"]'));
  expect(requests.at(-1)).toEqual({
    method: "POST",
    path: "/api/posts/" + id + "/reports",
    body: '{"reason":"spam"}',
  });
  expect(target.textContent).toContain("通報を受け付けました。");
});
test("削除後は投稿 ID で枠を確認し、本文を表示しない", async () => {
  own = true;
  await show();
  const popup = target.querySelector<HTMLElement>("[popover]")!;
  popup.showPopover = () => {};
  popup.hidePopover = () => {};
  target.querySelector<HTMLButtonElement>('[aria-label="投稿メニュー"]')!.click();
  button("削除").click();
  await waitFor(() => !!button("削除する"));
  button("削除する").click();
  await waitFor(() => !!target.textContent?.includes("削除された投稿"));
  expect(requests[1]).toEqual({ method: "DELETE", path: "/api/posts/" + id, body: undefined });
  expect(requests[2]?.path).toBe("/api/posts/" + id + "?includeAttachments=1&includeIndexable=1");
  expect(target.textContent).not.toContain("最初の本文");
});
test("一覧と返信の続きはカーソルを送り重複を除く", async () => {
  await show();
  button("もっと見る").click();
  await waitFor(() => target.querySelectorAll("article").length === 2);
  expect(requests.at(-1)?.path).toBe(
    "/api/posts?includeAttachments=1&before=" + encodeURIComponent(cursor),
  );
  expect(target.textContent).toContain("次の本文");
  await unmount(component);
  await show(12);
  button("もっと見る").click();
  await waitFor(() => target.querySelectorAll("article").length === 3);
  expect(requests.at(-1)?.path).toBe(
    "/api/posts/" + id + "/replies?includeAttachments=1&after=" + encodeURIComponent(cursor),
  );
  expect(target.textContent).toContain("次の返信");
});
test("総合一覧の履歴へ戻ると続き、スクロール位置、詳細でのいいねを復元する", async () => {
  await show();
  button("もっと見る").click();
  await waitFor(() => target.querySelectorAll("article").length === 2);
  const scroll = window.scrollTo;
  const restored = mock(() => {});
  window.scrollTo = restored;
  try {
    target.querySelector<HTMLAnchorElement>('a[href="/posts/12"]')!.click();
    await waitFor(() => goto.mock.calls.length === 2);
    const state = goto.mock.calls[0]![1].state!;
    await unmount(component);
    await show(12);
    heart().click();
    await waitFor(
      () => requests.at(-1)?.method === "PUT" && !heart().hasAttribute("aria-disabled"),
    );
    await unmount(component);
    page.state = state;
    page.url = new URL("https://tetraboard.net/posts");
    await show();
    expect(target.textContent).toContain("次の本文");
    expect(heart().getAttribute("aria-pressed")).toBe("true");
    expect(restored).toHaveBeenCalledWith(0, window.scrollY);
    expect(requests).toHaveLength(4);
  } finally {
    window.scrollTo = scroll;
  }
});

test("未ログインでは通報の案内といいねのアカウント連携を表示する", async () => {
  session.current = { status: "signed-out" };
  await show();
  button("通報").click();
  flushSync();
  expect(target.textContent).toContain("通報するにはログインしてください。");
  heart().click();
  await waitFor(() => !!target.querySelector("dialog[open]"));
  expect(target.textContent).toContain("掲示板のアカウント連携");
  expect(requests).toHaveLength(1);
});
test("詳細で投稿を削除した後は公開番号で返信を取得し、構造化データを消す", async () => {
  own = true;
  await show(12);
  expect(document.head.textContent).toContain("DiscussionForumPosting");
  const popup = target.querySelector<HTMLElement>("[popover]")!;
  popup.showPopover = () => {};
  popup.hidePopover = () => {};
  target.querySelector<HTMLButtonElement>('[aria-label="投稿メニュー"]')!.click();
  button("削除").click();
  await waitFor(() => !!button("削除する"));
  button("削除する").click();
  await waitFor(() => !!target.textContent?.includes("削除された投稿"));
  expect(requests[2]?.path).toBe("/api/posts/12?includeAttachments=1&includeIndexable=1");
  expect(target.textContent).not.toContain("最初の本文");
  expect(target.querySelectorAll("article")).toHaveLength(2);
  expect(document.head.textContent).not.toContain("DiscussionForumPosting");
});

test("リンクのコピーは公開番号を使い、失敗をメニューの下に表示する", async () => {
  await show();
  const popup = target.querySelector<HTMLElement>("[popover]")!;
  popup.showPopover = () => {};
  popup.hidePopover = () => {};
  const copy = mock(async (_text: string) => {
    throw new Error("denied");
  });
  const original = navigator.clipboard.writeText;
  const { happyDOM } = window as unknown as { happyDOM: { setURL(url: string): void } };
  const previous = window.location.href;
  happyDOM.setURL(page.url.href);
  navigator.clipboard.writeText = copy;
  try {
    target.querySelector<HTMLButtonElement>('[aria-label="投稿メニュー"]')!.click();
    button("リンクをコピー").click();
    await waitFor(() => !!target.textContent?.includes("リンクをコピーできませんでした。"));
    expect(copy).toHaveBeenCalledWith(new URL("/posts/12", window.location.origin).href);
  } finally {
    navigator.clipboard.writeText = original;
    happyDOM.setURL(previous);
  }
});

test("投稿メニューの幅は内容幅で指定し、マウスで開いたときは先頭項目を強調しない", async () => {
  own = true;
  await show();
  const popup = target.querySelector<HTMLElement>("[popover]")!;
  popup.showPopover = () => {};
  popup.hidePopover = () => {};
  expect(popup.classList.contains("box-content")).toBe(true);
  const trigger = target.querySelector<HTMLButtonElement>('[aria-label="投稿メニュー"]')!;
  trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  flushSync();
  expect(popup.querySelector('[data-focused="true"]')).toBeNull();
  const copy = button("リンクをコピー");
  copy.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  flushSync();
  expect(button("削除").dataset.focused).toBe("true");
  button("削除").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  flushSync();
  expect(copy.dataset.focused).toBe("true");
});

test("503 の再試行中は処理中の表示にし、連続送信を防ぐ", async () => {
  const { default: Missing } = await import("../src/lib/components/posts/Missing.svelte");
  const request = Promise.withResolvers<void>();
  const refresh = mock(() => request.promise);
  component = mount(Missing, { target, props: { retry: refresh } });
  flushSync();
  const retry = button("再試行");
  retry.click();
  retry.click();
  flushSync();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(retry.disabled).toBe(true);
  expect(retry.getAttribute("aria-busy")).toBe("true");
  request.resolve();
  await waitFor(() => !retry.disabled);
  expect(retry.getAttribute("aria-busy")).toBe("false");
});
