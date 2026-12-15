/// <reference types="@sveltejs/kit" />
import { mock, test, expect, beforeEach, afterEach, spyOn } from "bun:test";
import { mount, unmount, flushSync, tick } from "svelte";
import { reactiveProps } from "./testProps.svelte.ts";
import { lobbyMetadata } from "@tetraboard/protocol/lobby-metadata";
import { lobbyQuestions } from "../src/lib/server/lobbyQuestions.ts";
import * as startup from "../src/routes/games/[gameId=lobbyGame]/loadGameLobby.ts";
import { roomTimeControl } from "@tetraboard/protocol";
import { session } from "../src/lib/client/session.svelte.ts";
const url = "https://tetraboard.net/games/shogi";
const page = reactiveProps({ url: new URL(url), state: {} as Record<string, unknown> });
const goto = mock(async (path: string | URL, opts?: { state?: Record<string, unknown> }) => {
  page.url = new URL(path, page.url);
  page.state = opts?.state ?? {};
});
mock.module("$app/state", () => ({ page, navigating: {} }));
mock.module("$app/navigation", () => ({ goto }));
const { default: Lobby } = await import("../src/lib/components/lobby/GameLobby.svelte");
const original = globalThis.fetch;
let component: ReturnType<typeof mount>;
let target: HTMLDivElement;
let accepting = false;
let count = 0;
const paths: string[] = [];
beforeEach(() => {
  spyOn(navigator, "sendBeacon").mockReturnValue(true);
  target = document.createElement("div");
  document.body.append(target);
  page.url = new URL(url);
  page.state = {};
  goto.mockClear();
  paths.length = count = 0;
  localStorage.clear();
  sessionStorage.clear();
  session.current = { status: "signed-out" };
  accepting = false;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const path = String(input);
    paths.push(path);
    if (path === "/api/games/shogi/rankings/rating") return Response.json({ entries: [] });
    if (path === "/api/games/shogi/rankings?profilePreview=1")
      return Response.json({
        wins: [{ rank: 1, username: null, avatarUrl: null, name: "花子", value: 9 }],
        total: [],
      });
    if (path.includes("/shogi/posts"))
      return Response.json({
        posts: [],
        nextCursor: null,
        acceptingPosts: accepting,
        postingStopped: false,
        availableAtMs: 0,
        serverTimeMs: Date.now(),
      });
    if (path.includes("/lobby/rooms"))
      return Response.json({
        rooms: Array.from({ length: count }, (_, index) => ({
          id: String(12345 + index),
          instanceId: "00000000-0000-4000-8000-000000000010",
          game: "shogi",
          status: "waiting",
          capacity: 2,
          openSeats: 1,
          hostName: "太郎",
          humanCount: 1,
          cpuCount: 0,
          updatedAtMs: Date.now(),
          timeControl: roomTimeControl,
          participants: [{ kind: "human", avatarUrl: null, profileTarget: null }],
        })),
        totalCount: count,
        nextCursor: null,
      });
    return Response.json({}, { status: 404 });
  }, original);
});
afterEach(async () => {
  if (component) await unmount(component);
  target.remove();
  globalThis.fetch = original;
  mock.restore();
});
function render(mobile = false) {
  const media = window.matchMedia.bind(window);
  spyOn(window, "matchMedia").mockImplementation((query) =>
    Object.defineProperty(media(query), "matches", { value: mobile && query.includes("767px") }),
  );
  component = mount(Lobby, { target, props: { game: "shogi" } });
  flushSync();
}
async function waitFor(predicate: () => boolean) {
  for (let i = 0; i < 60 && !predicate(); i++) await Bun.sleep(5);
  expect(predicate()).toBe(true);
}
function button(text: string) {
  const node = [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
  expect(node).toBeDefined();
  return node!;
}
async function dialog(title: string) {
  await waitFor(() => target.querySelector("dialog[open] h2")?.textContent?.trim() === title);
}
async function renderPage() {
  const { default: Page } = await import("../src/routes/games/[gameId=lobbyGame]/+page.svelte");
  component = mount(Page, {
    target,
    props: {
      params: { gameId: "shogi" },
      form: null,
      data: {
        origin: page.url.origin,
        indexable: true,
        passThroughRouteIds: [],
        game: "shogi",
        content: lobbyMetadata.shogi,
        questions: lobbyQuestions.shogi,
        shell: {
          homeLabel: "TetraBoard 将棋のロビー",
          theme: "shogi",
          initialNavigation: "shogi",
          ownMain: true,
        },
      },
    },
  });
  flushSync();
}

test("ロビー本体の読み込み失敗を知らせ、ページ全体を再読み込みできる", async () => {
  const loading = Promise.withResolvers<typeof Lobby>();
  spyOn(startup, "loadGameLobby").mockReturnValue(loading.promise);
  await renderPage();
  expect(target.querySelector('[data-startup-status][role="status"]')?.textContent?.trim()).toBe(
    "対局画面を読み込んでいます…",
  );
  loading.reject(new TypeError("Failed to fetch dynamically imported module"));
  await waitFor(() => target.querySelector('[data-startup-status][role="alert"]') !== null);
  expect(target.querySelector("[data-startup-status]")?.textContent?.trim()).toBe(
    "画面を読み込めませんでした。アプリが更新された可能性があります。再読み込みしてください。",
  );
  const reload = target.querySelector<HTMLAnchorElement>(
    "a[data-startup-reload][data-sveltekit-reload]",
  );
  expect(reload?.textContent?.trim()).toBe("再読み込み");
  expect(reload?.href).toBe(window.location.href);
});

test("将棋ロビーのフッターから不具合・ご意見のページへ移動できる", async () => {
  await renderPage();
  await waitFor(() => target.querySelector("footer") !== null);
  expect(target.querySelector('footer a[href="/feedback"]')?.textContent?.trim()).toBe(
    "不具合・ご意見",
  );
  expect(target.querySelector("[data-startup-status]")).toBeNull();
});

test("ゲーム選択からの作成依頼だけを消して入室ダイアログを開く", async () => {
  page.state = { roomEntryIntent: "create", other: 1 };
  render();
  await dialog("ルームを作る");
  expect(page.state).toEqual({ other: 1 });
  expect(goto.mock.calls[0]?.[1]).toMatchObject({ replace: true, shallow: true });
  expect(target.textContent).toContain("持ち時間");
  expect(target.textContent).toContain("ルーム名");
});
test("遊び方、CPUレベル、公開ルーム作成を開く", async () => {
  render();
  button("遊び方").click();
  await dialog("将棋の遊び方");
  button("わかった").click();
  await tick();
  button("CPUと遊ぶ").click();
  await dialog("CPUと遊ぶ");
  expect(target.querySelectorAll('input[name="cpu-level"]').length).toBe(2);
  button("キャンセル").click();
  await tick();
  button("公開ルームを作る").click();
  await dialog("ルームを作る");
  await waitFor(() =>
    paths.some((p) => p.startsWith("/api/lobby/rooms?") && p.includes("game=shogi")),
  );
});
test("スマホのタブ切替とレート戦で他のクエリとハッシュを維持する", async () => {
  page.url = new URL(url + "?a=1#here");
  render(true);
  const links = target.querySelectorAll<HTMLAnchorElement>('nav[aria-label="ゲームロビー"] a');
  expect([...links].map((a) => a.textContent?.trim())).toEqual([
    "対局",
    "ランキング",
    "投稿",
    "大会",
  ]);
  expect(links[2]?.getAttribute("href")).toBe("/games/shogi/posts");
  for (const index of [1, 3, 0]) {
    links[index]!.click();
    await tick();
    expect(links[index]?.getAttribute("aria-current")).toBe("page");
    expect(page.url.searchParams.get("lobbyTab")).toBe(
      index === 1 ? "rankings" : index === 3 ? "tournaments" : null,
    );
    expect(!!target.querySelector('[aria-label="対局を始める"]')).toBe(index === 0);
  }
  button("レート戦").click();
  await tick();
  expect(page.url.href).toBe(url + "?a=1&matchmaking=1#here");
  expect(target.querySelector("dialog")).toBeNull();
});
test("投稿受付中の初回だけ掲示板公開を案内する", async () => {
  accepting = true;
  spyOn(document, "hasFocus").mockReturnValue(true);
  render();
  await dialog("掲示板を公開しました！");
  expect(localStorage.getItem("tetraboard:board-launch:seen")).toBe("1");
  button("あとで").click();
  await tick();
  expect(target.querySelector("dialog")).toBeNull();
});
test("総合ロビーは公開ルームを最初から全件表示し、人数で絞り込める", async () => {
  const { default: Rooms } = await import("../src/lib/components/lobby/GeneralLobbyRooms.svelte");
  count = 4;
  component = mount(Rooms, { target });
  const cards = () => target.querySelectorAll('ul[aria-label="公開ルーム一覧"] > li');
  await waitFor(() => cards().length === 4);
  expect(cards()[0]!.querySelector('a[href="/games/shogi"]')).not.toBeNull();
  expect(target.textContent).not.toContain("すべてのルームを見る");
  count = 0;
  button("四人用").click();
  await waitFor(() => target.textContent!.includes("四人用の公開ルームはありません"));
  expect(paths.at(-1)).toContain("capacity=4");
  expect(paths.at(-1)).not.toContain("game=");
});

test("総合ロビーの大会一覧はデータ取得後に大会カードを表示する", async () => {
  const { default: Tournaments } =
    await import("../src/lib/components/tournaments/TournamentList.svelte");
  const now = Date.now();
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    paths.push(String(input));
    return Response.json({
      tournaments: [
        {
          id: 1,
          name: "週末大会",
          game: "four-reversi",
          status: "finished",
          startsAtMs: now - 7200000,
          endsAtMs: now - 3600000,
          entryCount: 4,
          winners: [],
        },
      ],
      nextCursor: null,
      serverTimeMs: now,
    });
  }, original);
  component = mount(Tournaments, { target, props: { game: "all" } });
  await waitFor(() => target.querySelector('a[href="/tournaments/1"]') !== null);
  expect(paths).toContain("/api/tournaments?game=all");
  expect(target.textContent).toContain("週末大会");
  expect(target.textContent).toContain("結果を見る");
});

test("公開ルームを3件から展開し、観戦と参加に同じルームを使う", async () => {
  count = 4;
  render();
  const cards = () => target.querySelectorAll('ul[aria-label="公開ルーム一覧"] > li');
  await waitFor(() => cards().length === 3);
  button("すべてのルームを見る（4部屋）").click();
  await tick();
  expect(cards().length).toBe(4);
  target.querySelector<HTMLButtonElement>('[aria-label="ルーム 12345 を観戦"]')!.click();
  expect(goto.mock.calls.at(-1)?.[0]).toBe(
    "/rooms/12345?invite=00000000-0000-4000-8000-000000000010&watch=1",
  );
  target.querySelector<HTMLButtonElement>('[aria-label="ルーム 12345 に参加"]')!.click();
  await dialog("ルーム 12345 に参加");
});

test("PC のランキングは集計タブの隣で自動切替を停止でき、矢印キーで移動できる", async () => {
  render();
  const list = target.querySelector('[role="tablist"][aria-label="ランキングの集計項目"]')!;
  const pause = list.nextElementSibling as HTMLButtonElement;
  expect(pause.getAttribute("aria-label")).toBe("ランキングの自動切替を停止");
  pause.click();
  await tick();
  expect(pause.getAttribute("aria-label")).toBe("ランキングの自動切替を再開");
  const tabs = list.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  expect(tabs.length).toBe(2);
  tabs[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  expect(document.activeElement).toBe(tabs[1]!);
  await waitFor(() => tabs[1]!.getAttribute("aria-selected") === "true");
  expect(target.textContent).toContain("花子");
});

test("ランキングの詳細では勝利数と対局数を切り替えられる", async () => {
  render();
  await waitFor(() => target.textContent!.includes("まだ認定を完了したプレイヤーがいません。"));
  target
    .querySelector<HTMLButtonElement>('section[aria-labelledby="lobby-rankings-title"] button')!
    .click();
  await dialog("ランキング");
  const tabs = target.querySelectorAll<HTMLButtonElement>('dialog [role="tab"]');
  tabs[1]!.click();
  await tick();
  expect(target.querySelector("dialog")?.textContent).toContain("花子");
  tabs[2]!.click();
  await tick();
  expect(target.querySelector("dialog")?.textContent).toContain(
    "まだランキングの対象者がいません。",
  );
});

test("操作を始めた人には掲示板の案内を割り込ませず、既読にも設定しない", async () => {
  accepting = true;
  spyOn(document, "hasFocus").mockReturnValue(true);
  render();
  button("レート戦").click();
  await waitFor(() => target.textContent!.includes("まだ投稿はありません。"));
  expect(target.querySelector("dialog")).toBeNull();
  expect(localStorage.getItem("tetraboard:board-launch:seen")).toBeNull();
});
