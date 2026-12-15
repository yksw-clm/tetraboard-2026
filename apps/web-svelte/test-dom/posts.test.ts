/// <reference types="@sveltejs/kit" />
import { mock, test, expect, beforeEach, afterEach } from "bun:test";
import { flushSync, mount, unmount } from "svelte";
import archive from "../../../test-fixtures/matches/reversi-doubles-normal.json";
import { viewerKey } from "../src/lib/components/posts/board.svelte.ts";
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
const { selfPlayerId: _self, ...match } = archive.detail;
const returnKey = "tetraboard:registration-return";
let replyCount = 1;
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
  base.acceptingPosts = true;
  base.postingStopped = false;
  replyCount = 1;
  sessionStorage.removeItem(returnKey);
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
    if (path === "/api/auth/sign-in/social")
      return Response.json({ url: "https://accounts.google.com/login" });
    if (path === "/api/matches/" + match.id) return Response.json({ match });
    if (path.startsWith("/api/account/matches?mode=doubles")) {
      const { id, startedAtMs, endedAtMs, participants, game, settings } = match;
      return Response.json({
        matches: [
          {
            id,
            startedAtMs,
            endedAtMs,
            participants,
            game: settings.game,
            mode: settings.mode,
            result: game.result,
            moveCount: game.moveNumber,
          },
        ],
        nextCursor: null,
      });
    }
    if (path.startsWith("/api/account/matches?"))
      return Response.json({ matches: [], nextCursor: null });
    if (method === "POST" && path.includes("/posts")) {
      const { text, attachment } = JSON.parse(String(init?.body));
      if (path.includes("/replies?")) {
        replyCount++;
        return Response.json({
          reply: { ...reply, text, id: "12345678-1234-4234-8234-123456789015", postedAtMs: 500 },
          availableAtMs: 6000,
        });
      }
      return Response.json({
        post: {
          ...post,
          text,
          attachment,
          id: second,
          publicNumber: 13,
          postedAtMs: 500,
          gameId: path.split("/")[3],
        },
        availableAtMs: 6000,
      });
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
        post: { ...post, own, replyCount },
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
async function show(
  number: number | null = null,
  game: "four-reversi" | "shogi" | "reversi" | null = null,
) {
  component = mount(BoardPage, {
    target,
    props: {
      data: { number, game, initial: null, origin: page.url.origin, indexable: true },
    },
  });
  flushSync();
  await waitFor(() => !!heart() && !heart().hasAttribute("aria-disabled"));
}
function expectDialogTheme(...classes: string[]) {
  const dialog = target.querySelector("dialog[open]")!;
  expect(dialog.classList.contains("app-theme")).toBe(true);
  expect([...dialog.classList].filter((name) => name.startsWith("game-theme-"))).toEqual(classes);
}

test("将棋の掲示板でも連携は既定色で表示し、閲覧者の切り替えでダイアログを破棄する", async () => {
  const signedIn = session.current;
  session.current = { status: "signed-out" };
  page.url = new URL("/games/shogi/posts", page.url);
  await show(null, "shogi");
  await waitFor(() => !!button("投稿する"));
  const sibling = document.createElement("aside");
  target.append(sibling);
  write("将棋の投稿");
  button("投稿する").click();
  await waitFor(() => !!button("キャンセル"));
  expect(target.querySelector(".game-theme-shogi dialog[open]")).not.toBeNull();
  expectDialogTheme("game-theme-default");
  const cancel = button("キャンセル");
  expect(cancel.classList.contains("self-start")).toBe(true);
  expect(cancel.classList.contains("min-h-[42px]")).toBe(true);
  expect(cancel.classList.contains("min-h-11!")).toBe(false);
  expect(cancel.classList.contains("w-full")).toBe(false);
  session.current = signedIn;
  flushSync();
  await waitFor(() => !!button("投稿する") && !!heart());
  expect(target.querySelector("dialog")).toBeNull();
  expect(target.lastElementChild).toBe(sibling);
  expect(target.querySelectorAll("main").length).toBe(1);
  expect(target.querySelectorAll("article").length).toBe(1);
  expect(target.querySelector("textarea")?.value).toBe("");
  button("棋譜を添付").click();
  await waitFor(() => !!button("この局面を添付"));
  expectDialogTheme("game-theme-four-shogi", "game-theme-shogi");
  session.current = { status: "signed-out" };
  flushSync();
  await waitFor(() => !!button("投稿する") && !!heart());
  expect(target.querySelector("dialog")).toBeNull();
  expect(target.lastElementChild).toBe(sibling);
  expect(target.querySelectorAll("article").length).toBe(1);
});

test("リバーシの棋譜選択には明示したリバーシの配色を使う", async () => {
  page.url = new URL("/games/reversi/posts", page.url);
  await show(null, "reversi");
  await waitFor(() => !!button("棋譜を添付"));
  button("棋譜を添付").click();
  await waitFor(() => !!button("この局面を添付"));
  expectDialogTheme("game-theme-reversi");
});

test("投稿詳細の返信から開く連携は既定色を使う", async () => {
  session.current = { status: "signed-out" };
  page.url = new URL("/posts/12", page.url);
  await show(12);
  await waitFor(() => !!button("返信する"));
  write("返信します");
  button("返信する").click();
  await waitFor(() => !!button("キャンセル"));
  expect(target.querySelector(".game-theme-shogi dialog[open]")).not.toBeNull();
  expectDialogTheme("game-theme-default");
});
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
  expectDialogTheme("game-theme-four-shogi", "game-theme-shogi");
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
  expectDialogTheme("game-theme-four-shogi", "game-theme-shogi");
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
    write("書きかけ");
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
    await waitFor(() => target.querySelector("textarea")?.value === "書きかけ");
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
  expect(requests).toHaveLength(2);
  expect(requests[1]?.path).toBe("/api/login-providers");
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

function write(text: string) {
  const area = target.querySelector("textarea")!;
  area.value = text;
  area.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
  return area;
}
function choose(select: HTMLSelectElement, value: string) {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  flushSync();
}
test("投稿先と上限、変換中の送信抑止、再試行時の requestId と投稿後のルームリンク", async () => {
  const { happyDOM } = window as unknown as { happyDOM: { setURL(url: string): void } };
  const previous = window.location.href;
  happyDOM.setURL(page.url.href);
  try {
    await show();
    await waitFor(() => !!button("投稿する"));
    const select = target.querySelector("select")!;
    expect(select.options.length).toBe(6);
    choose(select, "gomoku");
    write("😀".repeat(1000));
    expect(button("投稿する").disabled).toBe(false);
    write("あ".repeat(1001));
    expect(button("投稿する").disabled).toBe(true);
    expect(target.textContent).toContain("1001/1000");
    const text = "参加 " + page.url.origin + "/rooms/12345";
    const area = write(text);
    const enter = () =>
      area.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }),
      );
    area.dispatchEvent(new Event("compositionstart", { bubbles: true }));
    enter();
    expect(requests).toHaveLength(1);
    area.dispatchEvent(new Event("compositionend", { bubbles: true }));
    fail = true;
    enter();
    await waitFor(() => !!target.textContent?.includes("操作できません。"));
    const first = requests.at(-1)!;
    expect(first.method).toBe("POST");
    expect(first.path).toBe("/api/games/gomoku/posts?includeAttachments=1");
    expect(JSON.parse(String(first.body))).toEqual({
      text,
      requestId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    });
    fail = false;
    button("投稿する").click();
    await waitFor(() => area.value === "");
    expect(requests.at(-1)).toEqual(first);
    expect(select.value).toBe("gomoku");
    expect(target.querySelector("article")?.textContent).toContain("ルーム 12345");
  } finally {
    happyDOM.setURL(previous);
  }
});
test("返信は投稿 ID に送信し、詳細から件数を取り直して返信を残す", async () => {
  await show(12);
  await waitFor(() => !!button("返信する"));
  expect(button("棋譜を添付")).toBeUndefined();
  const area = write("新しい返信");
  button("返信する").click();
  await waitFor(() => area.value === "");
  expect(requests[1]).toMatchObject({
    method: "POST",
    path: "/api/posts/" + id + "/replies?includeAttachments=1",
  });
  expect(JSON.parse(String(requests[1]?.body))).toEqual({
    text: "新しい返信",
    requestId: expect.any(String),
  });
  expect(requests[2]?.path).toBe("/api/posts/12?includeAttachments=1&includeIndexable=1");
  expect(target.textContent).toContain("返信 2 件");
  expect(target.textContent).toContain("新しい返信");
});
test("全体の受付停止とアカウントの投稿停止", async () => {
  base.acceptingPosts = false;
  await show();
  await waitFor(() => !!target.textContent?.includes("投稿は閲覧できます。"));
  expect(target.querySelector("textarea")).toBeNull();
  await unmount(component);
  base.acceptingPosts = true;
  base.postingStopped = true;
  await show(12);
  await waitFor(() => !!target.textContent?.includes("投稿を停止されています"));
  expect(target.querySelector("textarea")).toBeNull();
});
test("対局モードと公開棋譜 URL から局面を選び、投稿先を固定して送る", async () => {
  const { happyDOM } = window as unknown as { happyDOM: { setURL(url: string): void } };
  const previous = window.location.href;
  happyDOM.setURL(page.url.href);
  try {
    await show();
    await waitFor(() => !!button("棋譜を添付"));
    const area = write("この局面");
    choose(target.querySelector("select")!, "four-reversi");
    button("棋譜を添付").click();
    await waitFor(() => !!button("ダブルス"));
    button("ダブルス").click();
    await waitFor(() =>
      requests.some(
        (r) => r.path === "/api/account/matches?mode=doubles&includeMoveCount=1&includeMatchKind=1",
      ),
    );
    button("URLを貼る").click();
    flushSync();
    const field = target.querySelector<HTMLInputElement>("input[type=url]")!;
    field.value = page.url.origin + "/matches/" + match.id + "?position=37";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    button("読み込む").click();
    await waitFor(() => !!target.querySelector("dialog select"));
    const positions = target.querySelector<HTMLSelectElement>("dialog select")!;
    expect(positions.value).toBe("37");
    choose(positions, "36");
    button("この局面を添付").click();
    await waitFor(() => !!button("添付を外す"));
    expect(target.querySelector("select")!.disabled).toBe(true);
    expect(requests.filter((r) => r.path === "/api/matches/" + match.id)).toHaveLength(1);
    button("投稿する").click();
    await waitFor(() => area.value === "");
    const body = requests.find((r) => r.method === "POST")?.body;
    expect(JSON.parse(String(body)).attachment).toEqual({ matchId: match.id, position: 36 });
    expect(target.querySelector("select")!.disabled).toBe(false);
  } finally {
    happyDOM.setURL(previous);
  }
});
test("未ログインの連携直前に React 形式で保存し、一度だけ復元する", async () => {
  const signedIn = session.current;
  session.current = { status: "signed-out" };
  await show();
  await waitFor(() => !!button("投稿する"));
  choose(target.querySelector("select")!, "shogi");
  write("  下書き  ");
  button("投稿する").click();
  await waitFor(() => !!button("Googleで続ける"));
  expect(target.textContent).toContain("連携後も、入力した内容から続けられます。");
  expect(sessionStorage.getItem(returnKey)).toBeNull();
  button("Googleで続ける").click();
  await waitFor(() => !!sessionStorage.getItem(returnKey));
  expect(JSON.parse(sessionStorage.getItem(returnKey)!)).toEqual({
    path: "/posts",
    createdAt: expect.any(Number),
    oauthStarted: true,
    boardDraftViewer: "signed-out",
    boardDraft: { kind: "post", text: "  下書き  ", game: "shogi" },
  });
  session.current = signedIn;
  await waitFor(() => sessionStorage.getItem(returnKey) === null);
  expect(target.querySelector("textarea")?.value).toBe("  下書き  ");
  expect(target.querySelector("select")?.value).toBe("shogi");
  expect(requests.filter((r) => r.method === "POST" && r.path.includes("posts"))).toHaveLength(0);
});
test("ゲーム別の復帰先から添付を復元し、送信後は URL から取り除く", async () => {
  const path = "/games/four-reversi/posts?match=" + match.id + "&position=37";
  page.url = new URL(path, page.url);
  page.state = {
    registrationReturn: {
      path,
      createdAt: Date.now(),
      oauthStarted: true,
      boardDraft: { kind: "post", text: "復元" },
    },
  };
  await show(null, "four-reversi");
  await waitFor(() => !!button("添付を外す"));
  expect(page.state.registrationReturn).toBeUndefined();
  expect(target.querySelector("select")).toBeNull();
  expect(target.querySelector("textarea")?.value).toBe("復元");
  button("投稿する").click();
  await waitFor(() => page.url.search === "");
  expect(requests.find((r) => r.method === "POST")?.path).toBe(
    "/api/games/four-reversi/posts?includeAttachments=1",
  );
});
test("再確認中は下書きを隠し、同じ本人のときだけ戻す", async () => {
  const signedIn = session.current;
  await show();
  await waitFor(() => !!button("投稿する"));
  write("秘密の下書き");
  session.current = { status: "loading" };
  flushSync();
  expect(target.querySelector("textarea")).toBeNull();
  session.current = signedIn;
  await waitFor(() => target.querySelector("textarea")?.value === "秘密の下書き");
  session.current = { status: "signed-out" };
  flushSync();
  await waitFor(() => target.querySelector("textarea")?.value === "");
});
test("返信下書きは復帰先の公開番号と有効期限を検証する", async () => {
  page.url = new URL("/posts/12", page.url);
  const record = {
    path: "/posts/12",
    createdAt: Date.now(),
    oauthStarted: true,
    boardDraft: { kind: "reply", text: "連携前の返信" },
  };
  for (const stored of [
    { ...record, path: "/posts/13" },
    { ...record, createdAt: Date.now() - 3600000 },
    record,
  ]) {
    sessionStorage.setItem(returnKey, JSON.stringify(stored));
    await show(12);
    await waitFor(() => !!button("返信する"));
    expect(target.querySelector("textarea")?.value).toBe(stored === record ? "連携前の返信" : "");
    if (stored !== record) await unmount(component);
  }
  expect(sessionStorage.getItem(returnKey)).toBeNull();
});

test("本人の対局から最終局面を添付し、変更のキャンセルでは確定済みの局面を保つ", async () => {
  await show();
  await waitFor(() => !!button("棋譜を添付"));
  choose(target.querySelector("select")!, "four-reversi");
  button("棋譜を添付").click();
  await waitFor(() => !!button("ダブルス"));
  button("ダブルス").click();
  await waitFor(() => !!target.querySelector("dialog time"));
  const candidate = target.querySelector("dialog time")!.closest("button")!;
  expect(candidate.textContent).toContain(match.participants[0]!.name);
  candidate.click();
  await waitFor(() => !!target.querySelector("dialog select"));
  const last = String(archive.frameCount - 1);
  expect(target.querySelector<HTMLSelectElement>("dialog select")!.value).toBe(last);
  button("この局面を添付").click();
  await waitFor(() => !!button("変更"));
  button("変更").click();
  await waitFor(() => !!target.querySelector("dialog select"));
  choose(target.querySelector("dialog select")!, "0");
  button("キャンセル").click();
  await waitFor(() => !target.querySelector("dialog"));
  button("変更").click();
  await waitFor(() => !!target.querySelector("dialog select"));
  expect(target.querySelector<HTMLSelectElement>("dialog select")!.value).toBe(last);
  button("キャンセル").click();
  await waitFor(() => !target.querySelector("dialog"));
  button("添付を外す").click();
  flushSync();
  expect(target.querySelector("select")!.disabled).toBe(false);
});

test("認証失敗後に未ログインで明示的に戻ると本文・投稿先・添付が一度だけ戻る", async () => {
  const signedIn = session.current;
  session.current = { status: "signed-out" };
  page.state = {
    boardReturnViewer: "signed-out",
    registrationReturn: {
      path: "/posts",
      createdAt: Date.now(),
      oauthStarted: true,
      boardDraft: {
        kind: "post",
        game: "four-reversi",
        text: "再開する投稿",
        attachment: { matchId: match.id, position: 37 },
      },
    },
    other: 1,
  };
  await show();
  await waitFor(() => !!button("添付を外す"));
  expect(target.querySelector("textarea")?.value).toBe("再開する投稿");
  expect(target.querySelector("select")?.value).toBe("four-reversi");
  expect(page.state).toEqual({ other: 1 });
  session.current = signedIn;
  await waitFor(() => target.querySelector("textarea")?.value === "");
  expect(button("添付を外す")).toBeUndefined();
});
test("同じゲストの返信を復元し、別のゲストには渡さない", async () => {
  const guest = {
    name: "ゲスト",
    profileCompleted: true,
    avatarUrl: null,
    isGuest: true,
    profileId: "guest1",
  };
  session.current = { status: "signed-in", user: guest };
  page.url = new URL("/posts/12", page.url);
  page.state = {
    boardReturnViewer: viewerKey(),
    registrationReturn: {
      path: "/posts/12",
      createdAt: Date.now(),
      oauthStarted: false,
      boardDraft: { kind: "reply", text: "返信の続き" },
    },
  };
  await show(12);
  await waitFor(() => target.querySelector("textarea")?.value === "返信の続き");
  session.current = { status: "signed-in", user: { ...guest, profileId: "guest2" } };
  await waitFor(() => target.querySelector("textarea")?.value === "");
  expect(page.state).toEqual({});
});
test("復帰前に本人が変わったらゲーム掲示板の本文と URL の添付を破棄する", async () => {
  const path = "/games/four-reversi/posts?match=" + match.id + "&position=37";
  page.url = new URL(path, page.url);
  page.state = {
    boardReturnViewer: "signed-out",
    registrationReturn: {
      path,
      createdAt: Date.now(),
      oauthStarted: false,
      boardDraft: { kind: "post", text: "前の閲覧者" },
    },
  };
  await show(null, "four-reversi");
  await waitFor(() => !!button("投稿する"));
  expect(target.querySelector("textarea")?.value).toBe("");
  expect(button("添付を外す")).toBeUndefined();
  expect(page.url.search).toBe("");
  expect(page.state).toEqual({});
});
