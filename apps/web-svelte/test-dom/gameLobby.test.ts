/// <reference types="@sveltejs/kit" />
import { mock, test, expect, beforeEach, afterEach, spyOn } from "bun:test";
import { mockKit } from "./kit.ts";
import { mount, unmount, flushSync, tick } from "svelte";
import { reactiveProps } from "./testProps.svelte.ts";
import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
import { lobbyMetadata } from "@tetraboard/protocol/lobby-metadata";
import { lobbyQuestions } from "../src/lib/server/lobbyQuestions.ts";
import * as startup from "../src/routes/games/[gameId=lobbyGame]/loadGameLobby.ts";
import { roomTimeControl } from "@tetraboard/protocol";
import { createUuid } from "../src/lib/client/createUuid.ts";
import { session } from "../src/lib/client/session.svelte.ts";
const url = "https://tetraboard.net/games/shogi";
const page = reactiveProps({ url: new URL(url), state: {} as Record<string, unknown> });
const goto = mock(async (path: string | URL, opts?: { state?: Record<string, unknown> }) => {
  page.url = new URL(path, page.url);
  page.state = opts?.state ?? {};
});
type Pop = { type: "popstate"; delta: number; to: { url: URL }; cancel: () => void };
let navigate: (event: Pop) => void;
mockKit(page, {
  goto,
  beforeNavigate: (callback: typeof navigate) => {
    navigate = callback;
  },
});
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
    if (path === "/api/games/four-shogi/rankings?profilePreview=1&includeKnockouts=1") {
      const row = (name: string) => [{ rank: 1, username: null, avatarUrl: null, name, value: 9 }];
      return Response.json({
        singles: { first: row("個人首位"), total: [], knockouts: row("撃破首位") },
        doubles: { wins: row("ペア首位"), total: [] },
      });
    }
    if (path.endsWith("/rankings/rating")) return Response.json({ entries: [] });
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
    if (path.includes("/lobby/rooms")) {
      const game = new URL(path, url).searchParams.get("game") ?? "shogi";
      const four = game.startsWith("four-");
      return Response.json({
        rooms: Array.from({ length: count }, (_, index) => ({
          id: String(12345 + index),
          instanceId: "00000000-0000-4000-8000-000000000010",
          game,
          mode: four ? (index === 0 ? "doubles" : "singles") : undefined,
          status: "waiting",
          capacity: four ? 4 : 2,
          openSeats: four ? (index === 0 ? 0 : 3) : 1,
          hostName: "太郎",
          humanCount: four && index === 0 ? 4 : 1,
          cpuCount: 0,
          updatedAtMs: Date.now(),
          timeControl: roomTimeControl,
          participants: Array(four && index === 0 ? 4 : 1).fill({
            kind: "human",
            avatarUrl: null,
            profileTarget: null,
          }),
        })),
        totalCount: count,
        nextCursor: null,
      });
    }
    return Response.json({}, { status: 404 });
  }, original);
});
afterEach(async () => {
  if (component) await unmount(component);
  target.remove();
  globalThis.fetch = original;
  mock.restore();
});
function render(mobile = false, game: GameId = "shogi") {
  const media = window.matchMedia.bind(window);
  spyOn(window, "matchMedia").mockImplementation((query) =>
    Object.defineProperty(media(query), "matches", { value: mobile && query.includes("767px") }),
  );
  component = mount(Lobby, { target, props: { game } });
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
function expectPanelFocus() {
  const panel = target.querySelector('dialog[open] .modal__dialog[tabindex="-1"]');
  expect(panel).not.toBeNull();
  expect(document.activeElement).toBe(panel);
  expect(panel?.classList.contains("outline-none")).toBe(true);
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

test("将棋ロビーの不具合・ご意見は入力を保持し、送信中は閉じられない", async () => {
  await renderPage();
  await waitFor(() => target.querySelector("footer") !== null);
  expect(target.querySelector("[data-startup-status]")).toBeNull();
  expect(target.querySelector("footer button")?.textContent?.trim()).toBe("不具合・ご意見");
  expect(target.querySelector("footer a")?.getAttribute("href")).toBe("/updates");
  const result = Promise.withResolvers<Response>();
  let input;
  const fallback = globalThis.fetch;
  globalThis.fetch = Object.assign(async (path: RequestInfo | URL, init?: RequestInit) => {
    if (String(path) !== "/api/feedback") return fallback(path, init);
    input = JSON.parse(String((init!.body as FormData).get("input")));
    return result.promise;
  }, fallback);
  button("不具合・ご意見").click();
  await dialog("不具合・ご意見");
  expect(target.querySelector("dialog[open]")?.classList.contains("game-theme-shogi")).toBe(true);
  const kind = target.querySelector<HTMLSelectElement>("dialog[open] select")!;
  kind.value = "bug";
  kind.dispatchEvent(new Event("change", { bubbles: true }));
  const body = target.querySelector<HTMLTextAreaElement>("dialog[open] textarea")!;
  body.value = "表示が崩れる";
  body.dispatchEvent(new Event("input", { bubbles: true }));
  const close = () =>
    target.querySelector<HTMLButtonElement>('dialog[open] button[aria-label="閉じる"]')!;
  close().click();
  await waitFor(() => !target.querySelector("dialog[open]"));
  button("不具合・ご意見").click();
  await dialog("不具合・ご意見");
  flushSync(() => button("送信する").click());
  expect(input).toMatchObject({
    game: "shogi",
    body: "表示が崩れる",
    technical: { page: "lobby", game: "shogi" },
  });
  expect(close().disabled).toBe(true);
  const modal = target.querySelector("dialog[open]")!;
  expect(modal.dispatchEvent(new Event("cancel", { cancelable: true }))).toBe(false);
  modal.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await tick();
  expect(modal.hasAttribute("open")).toBe(true);
  result.resolve(Response.json({ id: createUuid() }));
  await waitFor(() => !!modal.querySelector('[role="status"]'));
  expect(close().disabled).toBe(false);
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
  expectPanelFocus();
  button("わかった").click();
  await tick();
  sessionStorage.setItem("tetraboard:practice-options:shogi", JSON.stringify({ level: 2 }));
  button("CPUと遊ぶ").click();
  await dialog("CPUと遊ぶ");
  expect(target.querySelectorAll('input[name="cpu-level"]').length).toBe(2);
  const chosen = target.querySelector<HTMLInputElement>('input[name="cpu-level"]:checked');
  expect(chosen?.value).toBe("2");
  expect(document.activeElement).toBe(chosen);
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
  await dialog("将棋のレート戦");
  expectPanelFocus();
});
test("投稿受付中の初回だけ掲示板公開を案内する", async () => {
  accepting = true;
  spyOn(document, "hasFocus").mockReturnValue(true);
  render();
  await dialog("掲示板を公開しました！");
  expectPanelFocus();
  expect(localStorage.getItem("tetraboard:board-launch:seen")).toBe("1");
  button("あとで").click();
  await tick();
  expect(target.querySelector("dialog")).toBeNull();
});
test("総合ロビーのゲームを選択ではダイアログ自体にフォーカスする", async () => {
  const { default: Rooms } = await import("../src/lib/components/lobby/GeneralLobbyRooms.svelte");
  component = mount(Rooms, { target });
  await tick();
  button("ルームを作る").click();
  await dialog("ゲームを選択");
  expectPanelFocus();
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
  expect(target.querySelector('[aria-label="公開ルームの対局モード"]')).toBeNull();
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
  expectPanelFocus();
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
  await dialog("将棋のレート戦");
  expectPanelFocus();
  expect(target.querySelector("[data-board-launch-dialog]")).toBeNull();
  expect(localStorage.getItem("tetraboard:board-launch:seen")).toBeNull();
});

const idle = { status: "idle", enabled: true, serverNowMs: 1000, waitingCount: 2 };
const queuePath = "/api/matchmaking/shogi";
function rated(fetchQueue: (path: string, init?: RequestInit) => Response, registered = true) {
  page.url = new URL(url + "?a=1&matchmaking=1#here");
  if (registered)
    session.current = {
      status: "signed-in",
      user: {
        name: "太郎",
        profileId: "taro",
        profileCompleted: true,
        isGuest: false,
        avatarUrl: null,
      },
    };
  const fallback = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === queuePath + "/rating") return Response.json({ status: "rated", rating: 1512.4 });
    if (path.startsWith(queuePath) || path === "/api/auth/sign-in/social")
      return fetchQueue(path, init);
    return fallback(input, init);
  }, original);
  render();
}
const contains = (value: string) =>
  target.querySelector("dialog")?.textContent?.includes(value) ?? false;
test("直リンクからログインを案内し、復帰先と入口を渡す", async () => {
  let body;
  rated((path, init) => {
    if (path === "/api/auth/sign-in/social") {
      body = JSON.parse(String(init?.body));
      return Response.json({ message: "ログインエラー" }, { status: 400 });
    }
    return Response.json(idle);
  }, false);
  await dialog("将棋のレート戦");
  expectPanelFocus();
  await waitFor(() => contains("レート戦に挑戦！"));
  expect(contains("Discordで続ける")).toBe(true);
  button("Googleで続ける").click();
  await waitFor(() => contains("ログインエラー"));
  expect(body).toMatchObject({
    provider: "google",
    analytics: { entry: "rated-match", game: "shogi" },
  });
  expect(JSON.parse(sessionStorage.getItem("tetraboard:registration-return")!)).toMatchObject({
    path: "/games/shogi?matchmaking=1",
    oauthStarted: false,
  });
  button("戻る").click();
  await tick();
  expect(page.url.href).toBe(url + "?a=1#here");
  expect(goto.mock.calls.at(-1)?.[1]).toMatchObject({ replace: true });
});

test("OAuth から履歴キャッシュで戻るとログインをやり直せてダイアログも閉じられる", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  rated(
    (path) =>
      Response.json(
        path === "/api/auth/sign-in/social"
          ? { url: "https://accounts.google.com/o/oauth2/auth" }
          : idle,
      ),
    false,
  );
  await waitFor(() => contains("Googleで続ける"));
  const google = button("Googleで続ける");
  const back = button("戻る");
  const close = target.querySelector<HTMLButtonElement>('dialog [aria-label="閉じる"]')!;
  google.click();
  await waitFor(() => assign.mock.calls.length === 1);
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: false }));
  await tick();
  for (const control of [google, back, close]) expect(control.disabled).toBe(true);

  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await tick();
  for (const control of [google, back, close]) expect(control.disabled).toBe(false);
  google.click();
  await waitFor(() => assign.mock.calls.length === 2);
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await tick();
  close.click();
  await tick();
  expect(page.url.href).toBe(url + "?a=1#here");
});

test("randomUUID が使えない環境でも UUID v4 で待機を開始する", async () => {
  spyOn(crypto, "randomUUID").mockImplementation(() => {
    throw Error("randomUUID unavailable");
  });
  let operationId = "";
  rated((path, init) => {
    if (!path.includes("/join?")) return Response.json(idle);
    const input = JSON.parse(String(init?.body));
    operationId = input.operationId;
    return Response.json({ ...idle, ...input, status: "waiting", version: 1 });
  });
  await waitFor(() => contains("対戦相手を探す"));
  button("対戦相手を探す").click();
  await waitFor(() => contains("対戦相手を探しています") && !!operationId);
  expect(operationId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
});

test("待機を続けた後、履歴移動を保留し、取り消しの成功後だけ再開する", async () => {
  const go = spyOn(window.history, "go").mockImplementation(() => {});
  let joined: Record<string, string> = {},
    cancelled: unknown;
  let attempts = 0;
  rated((path, init) => {
    if (path.includes("/join?")) {
      joined = JSON.parse(String(init?.body));
      return Response.json({
        ...idle,
        ...joined,
        version: 1,
        status: "waiting",
        joinedAtMs: 500,
        estimatedMatchAtMs: 11000,
      });
    }
    if (path.includes("/cancel?")) {
      cancelled = JSON.parse(String(init?.body));
      if (++attempts === 1) return Response.json({ message: "取消エラー" }, { status: 409 });
    }
    return Response.json(idle);
  });
  await waitFor(() => contains("対戦相手を探す"));
  expect(contains("1512")).toBe(true);
  button("対戦相手を探す").click();
  await waitFor(() => contains("マッチングの目安"));
  expect(contains("2人が待機中")).toBe(true);
  target.querySelector<HTMLButtonElement>('dialog [aria-label="閉じる"]')!.click();
  await tick();
  expect(target.querySelectorAll("dialog[open]")).toHaveLength(2);
  expect(document.activeElement).toBe(button("探し続ける"));
  button("探し続ける").click();
  await tick();
  expect(target.querySelectorAll("dialog[open]")).toHaveLength(1);
  const cancel = mock(() => {});
  navigate({ type: "popstate", delta: -2, to: { url: new URL(url) }, cancel });
  await tick();
  expect(cancel).toHaveBeenCalled();
  button("探すのをやめる").click();
  await waitFor(() => target.textContent!.includes("取消エラー"));
  expect(go).not.toHaveBeenCalled();
  button("探すのをやめる").click();
  await waitFor(() => go.mock.calls.length === 1);
  expect(go).toHaveBeenCalledWith(-2);
  expect(cancelled).toEqual({ ...joined, version: 1 });
  expect(sessionStorage.getItem("tetraboard:matchmaking:shogi:taro")).toBeNull();
});

test("再参加は一度だけ送信し、成立後に割当を再確認して資格を保存しルームへ移る", async () => {
  const replace = spyOn(window.location, "replace").mockImplementation(() => {});
  const instanceId = createUuid();
  const assignment = {
    roomId: "12345",
    instanceId,
    matchId: createUuid(),
    expiresAtMs: 50000,
    membership: { playerId: createUuid(), role: "player", token: "a".repeat(64) },
  };
  const intervals = spyOn(window, "setInterval");
  let joined: Record<string, string> | undefined;
  let reads = 0,
    joins = 0;
  page.state = { matchmakingRejoin: true };
  rated((path, init) => {
    if (path.includes("/join?")) {
      joins++;
      joined = JSON.parse(String(init?.body));
      return Response.json({ ...idle, ...joined, version: 1, status: "waiting" });
    } else reads++;
    return Response.json(
      joined ? { ...idle, ...joined, version: 1, status: "matched", assignment } : idle,
    );
  });
  await waitFor(() => contains("2人が待機中") && contains("対戦相手を探しています"));
  const poll = intervals.mock.calls.find(([, ms]) => ms === 3000)?.[0];
  if (typeof poll !== "function") throw Error("待機の定期照会がありません");
  poll();
  await waitFor(() => replace.mock.calls.length === 1);
  expect(joins).toBe(1);
  expect(reads).toBe(3);
  expect(page.state).toEqual({});
  expect(replace).toHaveBeenCalledWith("/rooms/12345?invite=" + instanceId);
  expect(sessionStorage.getItem("tetraboard:room:12345:membership")).toBe(
    assignment.membership.token,
  );
  expect(sessionStorage.getItem("tetraboard:matchmaking-room:12345")).toBeNull();
  expect(JSON.parse(sessionStorage.getItem("tetraboard:matchmaking:shogi:taro")!)).toEqual({
    ...joined!,
    version: 1,
  });
});

test("照会エラーから再取得し、別タブで始めた待機を引き継ぐ", async () => {
  const other = { operationId: createUuid(), controllerId: createUuid(), version: 1 };
  let reads = 0;
  rated((path, init) => {
    if (!reads++) return Response.json({ message: "照会エラー" }, { status: 503 });
    const takeover = path.includes("/takeover?");
    return Response.json({
      ...idle,
      status: "waiting",
      ...other,
      ...(takeover ? JSON.parse(String(init?.body)) : {}),
      version: takeover ? 2 : 1,
    });
  });
  await waitFor(() => contains("照会エラー"));
  button("状態を確認する").click();
  await waitFor(() => contains("別のタブ"));
  button("このタブで続ける").click();
  await waitFor(() => contains("対戦相手を探しています"));
  expect(JSON.parse(sessionStorage.getItem("tetraboard:matchmaking:shogi:taro")!)).toMatchObject({
    operationId: other.operationId,
    version: 2,
  });
});

test("再読み込みで保存済みの待機と一致してロックを取得できた場合は自動で引き継ぐ", async () => {
  const { queueDocumentController: controller } =
    await import("../src/lib/client/QueueDocumentController.ts");
  const previous = {
    controllerId: createUuid(),
    operationId: createUuid(),
    version: 3,
  };
  sessionStorage.setItem("tetraboard:matchmaking:shogi:taro", JSON.stringify(previous));
  spyOn(controller, "isReload").mockReturnValue(true);
  const acquire = spyOn(controller, "acquire").mockResolvedValue(true);
  let request: Record<string, unknown> = {};
  rated((path, init) => {
    if (!path.includes("/takeover?"))
      return Response.json({ ...idle, ...previous, status: "waiting" });
    request = JSON.parse(String(init?.body));
    return Response.json({ ...idle, ...request, status: "waiting", version: 4 });
  });
  await waitFor(() => contains("対戦相手を探しています"));
  expect(acquire).toHaveBeenCalledWith("matchmaking:shogi:taro");
  expect(request).toEqual({ ...previous, controllerId: controller.getIdentity() });
});

test("前局の結果を保存中なら再参加を破棄し、次の対戦を探さない", async () => {
  page.state = { matchmakingRejoin: true };
  const requests: string[] = [];
  rated((path) => {
    requests.push(path);
    return Response.json({
      ...idle,
      previousMatch: { phase: "saving", game: "four-reversi", matchId: createUuid() },
    });
  });
  await waitFor(() => contains("前局の結果を保存しています"));
  expect(page.state).toEqual({});
  expect(contains("対戦相手を探す")).toBe(false);
  expect(requests).toHaveLength(1);
});

for (const enabled of [true, false, "失敗"] as const) {
  test(`リバーシのレート戦ボタンは状態取得が ${enabled} のとき`, async () => {
    const fallback = globalThis.fetch;
    let requested = false;
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== "/api/matchmaking/reversi") return fallback(input, init);
      requested = true;
      if (enabled === "失敗") throw Error("通信エラー");
      return Response.json({ ...idle, enabled });
    }, original);
    render(false, "reversi");
    await waitFor(
      () => requested && target.textContent!.includes("まだ認定を完了したプレイヤーがいません。"),
    );
    expect(
      [...target.querySelectorAll("button")].some((b) => b.textContent?.trim() === "レート戦"),
    ).toBe(enabled === true);
  });
}
test("ボタンを出せなくても四人将棋の直リンクはレート戦を開く", async () => {
  page.url = new URL("/games/four-shogi?matchmaking=1", url);
  render(false, "four-shogi");
  await dialog("四人将棋のレート戦");
  expect(paths).toContain("/api/matchmaking/four-shogi");
  expect(target.querySelector('[aria-label="対局を始める"]')?.textContent).not.toContain(
    "レート戦",
  );
});
test("四人将棋のランキングは対局モードで集計項目と成績が切り替わる", async () => {
  page.url = new URL("/games/four-shogi?lobbyTab=rankings", url);
  render(true, "four-shogi");
  const labels = () =>
    [...target.querySelectorAll('[aria-label="ランキングの集計項目"] button')].map((b) =>
      b.textContent?.trim(),
    );
  expect(labels()).toEqual(["レート", "優勝数", "対局数", "撃破数"]);
  button("優勝数").click();
  await waitFor(() => target.textContent!.includes("個人首位"));
  button("撃破数").click();
  await tick();
  expect(target.textContent).toContain("撃破首位");
  const modes = target.querySelectorAll<HTMLButtonElement>(
    '[aria-label="ランキングの対局モード"] button',
  );
  modes[1]!.click();
  await tick();
  expect(labels()).toEqual(["勝利数", "対局数"]);
  expect(target.textContent).toContain("ペア首位");
  expect(target.textContent).toContain("対人戦のみ集計");
  modes[0]!.click();
  await tick();
  expect(button("レート").getAttribute("aria-selected")).toBe("true");
});
for (const game of ["four-reversi", "four-shogi"] as const)
  test(game + "は練習のモードとレベルを保存する", async () => {
    const assign = spyOn(window.location, "assign").mockImplementation(() => {});
    const key = "tetraboard:practice-options:" + game;
    sessionStorage.setItem(key, JSON.stringify({ level: 2, mode: "singles" }));
    render(false, game);
    if (game === "four-reversi") button("レート戦");
    button("CPUと遊ぶ").click();
    await dialog("CPUと遊ぶ");
    expect(document.activeElement).toBe(target.querySelector('input[name="mode"]:checked'));
    target.querySelector<HTMLInputElement>('input[value="doubles"]')!.click();
    await tick();
    button("対局を始める").click();
    expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual({ level: 2, mode: "doubles" });
    expect(assign).not.toHaveBeenCalled();
    expect(goto).toHaveBeenCalledWith("/games/" + game + "/practice", {
      state: { entry: "lobby", level: 2, mode: "doubles" },
    });
    button("キャンセル").click();
    await tick();
    button("CPUと遊ぶ").click();
    await dialog("CPUと遊ぶ");
    expect(document.activeElement).toBe(target.querySelector('input[value="doubles"]'));
  });
for (const [game, heading] of [
  ["reversi", "相手の石を挟んで返そう"],
  ["gomoku", "禁手ルールを選べます"],
  ["four-reversi", "全滅させる手は禁止"],
  ["four-shogi", "王手を受けた人の手番を優先"],
  ["four-gomoku", "4色で五連を目指そう"],
] as const) {
  test(`${game} の一覧取得と遊び方`, async () => {
    render(false, game);
    await waitFor(() => paths.includes("/api/tournaments?game=" + game));
    expect(paths).toContain("/api/tournaments/lobby?view=sections&game=" + game);
    expect(paths.some((p) => p.startsWith("/api/lobby/rooms?") && p.includes("game=" + game))).toBe(
      true,
    );
    expect(paths.some((p) => p.startsWith("/api/matches?game=" + game + "&"))).toBe(true);
    if (game.includes("gomoku")) {
      expect(paths.some((p) => p.endsWith("/rankings/rating"))).toBe(false);
      expect(target.querySelector('[aria-label="対局を始める"]')?.textContent).not.toContain(
        "レート戦",
      );
      expect(target.textContent).toContain(game === "gomoku" ? "勝利数" : "シングルス・優勝数");
    }
    button("遊び方").click();
    await dialog(gameCatalog[game].name + "の遊び方");
    await waitFor(() => contains(heading));
  });
}

for (const [game, mobile] of [
  ["four-reversi", false],
  ["four-shogi", true],
  ["four-gomoku", false],
] as const) {
  test(`${game} の公開ルームを対局モードと参加可否で絞り込む`, async () => {
    count = 5;
    page.url = new URL("/games/" + game + "?other=1", url);
    const initialUrl = page.url.href;
    render(mobile, game);
    const section = target.querySelector('section[aria-labelledby="public-rooms-title"]')!;
    const modes = section.querySelectorAll<HTMLButtonElement>(
      '[aria-label="公開ルームの対局モード"] button',
    );
    expect([...modes].map((b) => b.textContent?.trim())).toEqual([
      "すべて",
      "シングルス",
      "ダブルス",
    ]);
    expect(modes[0]!.getAttribute("aria-pressed")).toBe("true");
    const cards = () => section.querySelectorAll("ul > li");
    await waitFor(() => cards().length === 3);
    button("すべてのルームを見る（5部屋）").click();
    await tick();
    expect(cards()).toHaveLength(5);
    const list = section.querySelector("ul")!.parentElement!;
    list.scrollTop = 80;
    modes[1]!.click();
    await tick();
    expect(list.scrollTop).toBe(0);
    expect(cards()).toHaveLength(3);
    expect(section.textContent).toContain("すべてのルームを見る（4部屋）");
    modes[2]!.click();
    await tick();
    expect(modes[2]!.getAttribute("aria-pressed")).toBe("true");
    expect(cards()).toHaveLength(1);
    expect(section.querySelector('[aria-label="ルーム 12345 を観戦"]')).not.toBeNull();
    const joinable = section.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    joinable.click();
    await tick();
    expect(section.textContent).toContain("参加できる公開ルームはありません");
    modes[0]!.click();
    await tick();
    expect(section.textContent).toContain("4部屋");
    expect(paths.filter((p) => p.startsWith("/api/lobby/rooms?"))).toHaveLength(1);
    expect(page.url.href).toBe(initialUrl);
    expect(goto).not.toHaveBeenCalled();
    count = 0;
    section.querySelector<HTMLButtonElement>('[aria-label="公開ルームを更新"]')!.click();
    await waitFor(() => section.textContent!.includes("参加できる公開ルームはありません"));
    joinable.click();
    modes[2]!.click();
    await tick();
    expect(section.textContent).toContain("ダブルスの公開ルームはありません");
  });
}

const registrationKey = "tetraboard:registration-return";
function registrationReturn() {
  return {
    path: "/games/shogi",
    createdAt: Date.now(),
    oauthStarted: true,
    entry: { intent: "join", name: "てとら", mode: "singles", roomCode: "54321" },
  };
}
test("ログインから復元した入力と履歴は戻る・進むで再適用しない", async () => {
  page.state = { registrationReturn: registrationReturn(), other: 1 };
  render();
  await dialog("ルーム番号で参加");
  const values = [...target.querySelectorAll("dialog input")].map(
    (input) => (input as HTMLInputElement).value,
  );
  expect(values).toContain("てとら");
  expect(values).toContain("54321");
  expect(page.state).toEqual({ other: 1 });
  expect(goto.mock.calls[0]?.[1]).toMatchObject({ replace: true, shallow: true });
  await unmount(component);
  component = mount(Lobby, { target, props: { game: "shogi" } });
  await tick();
  expect(target.querySelector("dialog")).toBeNull();
});
test("React の履歴から選択した部屋を復元する", async () => {
  const saved = registrationReturn();
  window.history.replaceState(
    {
      usr: { registrationReturn: { ...saved, entry: { ...saved.entry, selectedRoomId: "12345" } } },
    },
    "",
  );
  try {
    render();
    await dialog("ルーム 12345 に参加");
    expect(goto.mock.calls[0]?.[1]).toMatchObject({ replace: true, shallow: true, state: {} });
  } finally {
    window.history.replaceState(null, "");
  }
});
test("履歴がなくても OAuth 開始済みの同じロビーの下書きだけを一度取り出す", async () => {
  sessionStorage.setItem(registrationKey, JSON.stringify(registrationReturn()));
  render();
  await dialog("ルーム番号で参加");
  expect(sessionStorage.getItem(registrationKey)).toBeNull();
});
test("総合ロビーへの復帰では履歴から戻り先だけを消し部屋を選ばない", async () => {
  const { default: General } = await import("../src/routes/+page.svelte");
  const { load } = await import("../src/routes/+page.server.ts");
  page.url = new URL("/", url);
  page.state = {
    registrationReturn: { path: "/", createdAt: Date.now(), oauthStarted: true },
    other: 1,
  };
  const originalMedia = globalThis.matchMedia;
  globalThis.matchMedia = window.matchMedia.bind(window);
  try {
    component = mount(General, {
      target,
      props: {
        params: {},
        form: null,
        data: { ...load(), origin: page.url.origin, indexable: false, passThroughRouteIds: [] },
      },
    });
    flushSync();
    await waitFor(() => !page.state.registrationReturn);
    expect(page.state).toEqual({ other: 1 });
    expect(target.querySelector("dialog")).toBeNull();
  } finally {
    globalThis.matchMedia = originalMedia;
  }
});
