/// <reference types="@sveltejs/kit" />
import { mock, spyOn, test, expect, beforeEach, afterEach } from "bun:test";
import { mount, unmount, flushSync } from "svelte";
import { session } from "../src/lib/client/session.svelte.ts";
import { playerPage } from "../src/lib/server/player.ts";
import { updatesPage } from "../src/lib/server/updates.ts";
import { reactiveProps } from "./testProps.svelte.ts";

const origin = "https://tetraboard.net";
const profileId = "12345678-1234-4234-8234-123456789012";
const page = reactiveProps({
  url: new URL("/users/@hana", origin),
  state: {} as Record<string, unknown>,
});
const goto = mock(async (_path: string, _options: object) => {});
const refreshAll = mock(async () => {});
mock.module("$app/state", () => ({ page, navigating: {} }));
mock.module("$app/navigation", () => ({ goto, refreshAll }));
const { default: Player } = await import("../src/lib/components/players/PublicPlayerPage.svelte");
const { default: Updates } = await import("../src/lib/components/updates/UpdatesPage.svelte");
const original = globalThis.fetch;
let target: HTMLDivElement;
let component: ReturnType<typeof mount>;
const requests: string[] = [];
const player = {
  kind: "account",
  profileId,
  username: "hana",
  name: "花子",
  avatarUrl: null,
  stats: { singles: { total: 4, first: 2 }, doubles: { total: 8, wins: 3 } },
};
const env = {
  APP_ORIGIN: origin,
  API: {
    async fetch(req: Request) {
      const url = new URL(req.url);
      if (url.pathname.endsWith("/matches")) return Response.json({ matches: [] });
      if (url.pathname.endsWith("/game-ratings")) return Response.json({ profileId, games: null });
      if (url.pathname.endsWith("/tournament-wins")) return Response.json({ profileId, count: 2 });
      return Response.json({ ...player, game: url.searchParams.get("game") });
    },
  },
};
beforeEach(() => {
  target = document.createElement("div");
  document.body.append(target);
  goto.mockClear();
  refreshAll.mockClear();
  requests.length = 0;
  page.url = new URL("/users/@hana?game=four-shogi", origin);
  page.state = { profileBackSteps: 1 };
  session.current = { status: "signed-out" };
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const path = String(input);
    requests.push(path);
    if (path.endsWith("/supporter-badge")) return Response.json({ months: 3 });
    if (path.endsWith("/header")) return Response.json({ imageUrl: path + "/" + profileId });
    if (path.endsWith("/header/" + profileId))
      return new Response(new Blob(["image"], { type: "image/webp" }));
    if (path.includes("view=history")) {
      const next = path.endsWith("&cursor=2");
      return Response.json({
        profileId,
        items: [{ id: next ? 1 : 2, name: next ? "前回の大会" : "今回の大会", startsAtMs: 100 }],
        nextCursor: next ? null : 2,
      });
    }
    return Response.json({}, { status: 404 });
  }, original);
});
afterEach(async () => {
  if (component) await unmount(component);
  target.remove();
  globalThis.fetch = original;
  session.current = { status: "signed-out" };
  mock.restore();
});
async function waitFor(predicate: () => boolean) {
  for (let i = 0; i < 100 && !predicate(); i++) await Bun.sleep(5);
  expect(predicate()).toBe(true);
}
function button(text: string) {
  return Array.from(target.querySelectorAll("button")).find(
    (button) => button.textContent?.trim() === text,
  )!;
}
async function showPlayer(
  targetParams: { handle?: string; profileId?: string } = { handle: "@hana" },
) {
  const props = reactiveProps({ data: await playerPage(env, () => {}, page.url, targetParams) });
  component = mount(Player, { target, props });
  flushSync();
  return props;
}
test("モードとゲームを切り替えた履歴を残し、戦績を更新する", async () => {
  const props = await showPlayer();
  expect(target.textContent).toContain("4局 2優勝");
  button("ダブルス").click();
  expect(goto).toHaveBeenCalledWith("/users/@hana?game=four-shogi&mode=doubles", {
    state: { profileBackSteps: 2 },
  });
  page.url = new URL(goto.mock.calls[0]![0], origin);
  page.state = { profileBackSteps: 2 };
  props.data = await playerPage(env, () => {}, page.url, { handle: "@hana" });
  flushSync();
  expect(target.textContent).toContain("8局 3勝");
  expect(button("ダブルス").getAttribute("aria-pressed")).toBe("true");
  button("四人将棋").click();
  expect(goto).toHaveBeenCalledTimes(1);
  button("将棋").click();
  expect(goto).toHaveBeenLastCalledWith("/users/@hana?game=shogi", {
    state: { profileBackSteps: 3 },
  });
  const back = spyOn(window.history, "go").mockImplementation(() => {});
  button("戻る").click();
  expect(back).toHaveBeenCalledWith(-2);
});
test("本人確認後は選択を React のアカウントへ渡す", async () => {
  const replace = spyOn(window.history, "replaceState").mockImplementation(() => {});
  const reload = spyOn(window.location, "reload").mockImplementation(() => {});
  session.current = { status: "loading" };
  page.url.search = "?game=four-shogi&mode=doubles";
  await showPlayer();
  expect(reload).not.toHaveBeenCalled();
  session.current = {
    status: "signed-in",
    user: { profileId, name: "花子", avatarUrl: null, isGuest: false, profileCompleted: true },
  };
  flushSync();
  expect(replace.mock.calls[0]?.[0]).toMatchObject({
    usr: {
      accountSelection: {
        game: "four-shogi",
        modes: { "four-shogi": "doubles", shogi: "singles" },
      },
    },
  });
  expect(replace.mock.calls[0]?.[2]).toBe("/account");
  expect(reload).toHaveBeenCalledTimes(1);
});
test("旧 URL はクエリとハッシュを保ち、名義が違う場合は表示しない", async () => {
  page.url = new URL("/players/" + profileId + "/?game=four-shogi#stats", origin);
  const props = await showPlayer({ profileId });
  expect(goto).toHaveBeenCalledWith("/users/@hana?game=four-shogi#stats", {
    replaceState: true,
    state: { profileBackSteps: 1, expectedProfileId: profileId },
  });
  page.url = new URL("/users/@hana?game=four-shogi", origin);
  page.state = { expectedProfileId: "different" };
  props.data = await playerPage(env, () => {}, page.url, { handle: "@hana" });
  flushSync();
  expect(target.textContent).toContain("プロフィールを表示できません。");
  expect(target.textContent).not.toContain("花子");
});
test("ヘッダーとサポーターを表示し、優勝歴は開いた後に続きまで読む", async () => {
  await showPlayer();
  await waitFor(() => !!target.querySelector('img[alt="プロフィールのヘッダー画像"]'));
  expect(target.textContent).toContain("連続3ヶ月");
  expect(requests.some((path) => path.includes("view=history"))).toBe(false);
  target.querySelector<HTMLButtonElement>('[aria-label="大会優勝 2回"]')!.click();
  await waitFor(() => !!button("もっと見る"));
  button("もっと見る").click();
  await waitFor(() => !!target.textContent?.includes("前回の大会"));
  expect(target.textContent).toContain("今回の大会");
  expect(requests.at(-1)).toEndWith("view=history&cursor=2");
  expect(button("もっと見る")).toBeUndefined();
  window.dispatchEvent(new Event("offline"));
  flushSync();
  expect(target.textContent).not.toContain("連続3ヶ月");
  expect(target.querySelector('img[alt="プロフィールのヘッダー画像"]')).toBeNull();
});
test("お知らせ一覧から本文へ進み、既読の失敗を再試行する", async () => {
  const announcement = { id: "news", kind: "other", date: "2026-12-15", title: "お知らせの題" };
  const api = {
    APP_ORIGIN: origin,
    API: {
      async fetch(req: Request) {
        return Response.json(
          req.url.endsWith("/news")
            ? { ...announcement, body: "本文です" }
            : { announcements: [{ ...announcement, summary: "概要です" }], nextCursor: "next" },
        );
      },
    },
  };
  const props = reactiveProps({ data: await updatesPage(api, () => {}, page.url) });
  const readAnnouncement = mock(async (_id: string) => {
    if (readAnnouncement.mock.calls.length === 1) throw new Error();
  });
  const notifications = spyOn(
    await import("../src/lib/notifications/centerContext.ts"),
    "useNotifications",
  ).mockReturnValue({ center: { readAnnouncement } });
  component = mount(Updates, { target, props });
  flushSync();
  expect(target.querySelector('a[href="/updates/news"]')?.textContent).toBe("お知らせの題");
  expect(target.querySelector('a[href="/updates?cursor=next"]')?.textContent).toContain(
    "もっと見る",
  );
  expect(readAnnouncement).not.toHaveBeenCalled();
  props.data = await updatesPage(api, () => {}, page.url, "news");
  await waitFor(() => !!button("再試行"));
  expect(target.textContent).toContain("本文です");
  expect(target.textContent).toContain("既読を保存できませんでした。");
  button("再試行").click();
  await waitFor(() => readAnnouncement.mock.calls.length === 2);
  expect(readAnnouncement).toHaveBeenCalledWith("news");
  expect(target.textContent).not.toContain("概要です");
  notifications.mockRestore();
});
