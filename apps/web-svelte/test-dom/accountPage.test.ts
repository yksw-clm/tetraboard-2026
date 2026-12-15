/// <reference types="@sveltejs/kit" />
import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { flushSync, mount, unmount } from "svelte";
import { gameCatalog, type AccountProfile } from "@tetraboard/protocol";
import { session, loadSession } from "../src/lib/client/session.svelte.ts";
import { profileSetupPath } from "../src/lib/client/profileSetup.ts";
import { registrationReturnKey } from "../src/lib/client/registrationReturn.ts";
import { guestRegistrationKey } from "../src/lib/client/guestRegistration.ts";
import { mockKit } from "./kit.ts";

const page = {
  url: new URL("https://tetraboard.net/account"),
  state: {},
  data: { passThroughRouteIds: [] },
};
const goto = mock(async (_path: string | URL, options?: { state?: object }) => {
  page.state = options?.state ?? {};
});
mockKit(page, { goto });
const { default: Account } = await import("../src/routes/account/+page.svelte");
const { default: Menu } = await import("../src/lib/components/AccountMenu.svelte");
const target = document.createElement("div");
const original = globalThis.fetch;
const viewerRef = "a".repeat(22);
const registered = {
  profileId: crypto.randomUUID(),
  name: "太郎",
  username: "taro",
  avatarUrl: null,
  profileCompleted: true,
  profileMessage: "よろしく",
  favoriteGames: ["shogi"],
} satisfies AccountProfile;
let user: AccountProfile;
let component: ReturnType<typeof mount>;
let requests: string[];
let providers: string[];
let patch: RequestInit | undefined;
let header: (init?: RequestInit) => Response | Promise<Response>;
let imageUrl: string | null;
let readSession: () => Response | Promise<Response>;
function login(profile: AccountProfile) {
  user = profile;
  session.current = {
    status: "signed-in",
    user: {
      profileId: profile.profileId ?? undefined,
      username: profile.username ?? undefined,
      name: profile.name,
      profileCompleted: profile.profileCompleted,
      isGuest: profile.isGuest,
      avatarUrl: null,
    },
  };
}
beforeEach(() => {
  login(registered);
  page.url.search = "";
  page.state = {};
  sessionStorage.clear();
  goto.mockClear();
  requests = [];
  providers = ["google", "discord"];
  patch = undefined;
  imageUrl = null;
  header = () => Response.json({ viewerRef, hasImage: false, canReplace: true, version: null });
  readSession = () => Response.json({ user });
  document.body.append(target);
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    requests.push(path);
    if (path === "/api/login-providers") return Response.json({ providers });
    if (path === "/api/account/session") return readSession();
    if (init?.method === "PATCH") {
      patch = init;
      const name =
        init.body instanceof FormData ? init.body.get("name") : JSON.parse(String(init.body)).name;
      return Response.json({ ...user, name });
    }
    if (path.endsWith("/tournament-wins"))
      return Response.json({ profileId: user.profileId, count: 2 });
    if (path.startsWith("/api/account/stats")) {
      const doubles = { total: 5, wins: 3, losses: 1, draws: 1 };
      const singles = { total: 2, first: 1, second: 1, third: 0, fourth: 0 };
      if (path.endsWith("four-shogi"))
        return Response.json({ singles: { ...singles, knockouts: 3, perfectWins: 1 }, doubles });
      return Response.json(path.includes("?") ? doubles : { singles, doubles });
    }
    if (path.startsWith("/api/account/matches")) {
      const query = new URL(path, page.url).searchParams;
      return Response.json({ matches: [], filter: query.get("filter") ?? "all", nextCursor: null });
    }
    if (path.endsWith("/formation-stats")) return Response.json([]);
    if (path.endsWith("/offer")) return Response.json({ action: "closed", viewerRef });
    if (path.endsWith("/profile-header")) return header(init);
    if (path.endsWith("/badge-visibility"))
      return Response.json({
        viewerRef,
        intervalId: crypto.randomUUID(),
        revision: null,
        enabled: false,
        supporterBadgeMonths: 4,
        badgeUntil: new Date(Date.now() + 90000).toISOString(),
        serverTimeMs: Date.now(),
      });
    if (path.endsWith("/header")) return Response.json({ imageUrl });
    if (path === imageUrl) return new Response(new Blob(["saved"], { type: "image/webp" }));
    return new Response(null, { status: 404 });
  }, original);
});
afterEach(async () => {
  await unmount(component);
  target.remove();
  sessionStorage.clear();
  window.history.replaceState({}, "");
  globalThis.fetch = original;
  mock.restore();
});
function render() {
  component = mount(Account, { target });
  flushSync();
}
async function waitFor(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++) await Bun.sleep(5);
  expect(check()).toBe(true);
}
const has = (text: string) => target.textContent?.includes(text) ?? false;
function click(text: string) {
  const button = Array.from(target.querySelectorAll("button")).find(
    (b) => b.textContent.trim() === text,
  );
  expect(button).toBeDefined();
  button!.click();
  flushSync();
}
async function edit() {
  await waitFor(() => has("プロフィールを編集"));
  click("プロフィールを編集");
  await waitFor(() => !!target.querySelector("form"));
  const input = target.querySelector<HTMLInputElement>('[name="name"]')!;
  input.value = "次郎";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
}
test("確認中と失敗時はゲームを選択でき、再試行で本人を表示する", async () => {
  session.current = { status: "loading" };
  render();
  expect(has("ログイン状態を確認しています…")).toBe(true);
  expect(target.querySelectorAll('[aria-label="プロフィールのゲーム"] button')).toHaveLength(6);
  session.current = { status: "error" };
  await waitFor(() => has("再試行"));
  click("再試行");
  await waitFor(() => has("よろしく"));
});
test("未ログインなら履歴を置き換える", async () => {
  session.current = { status: "signed-out" };
  render();
  await waitFor(() => goto.mock.calls.length > 0);
  expect(goto).toHaveBeenCalledWith("/login", { replace: true, state: { sessionLost: false } });
});
test("未設定の移動は殻だけが担当する", async () => {
  login({ ...registered, profileCompleted: false });
  expect(profileSetupPath(session.current, page.url, {})).toBe("/account/setup");
  render();
  await Bun.sleep(30);
  expect(goto).not.toHaveBeenCalled();
  expect(requests).toHaveLength(0);
});
test("登録者の詳細と称号、戦績を表示し、PATCH で保存する", async () => {
  render();
  await waitFor(() => has("まだ対局履歴がありません。") && has("大会優勝") && has("勝率"));
  expect(has("よろしく")).toBe(true);
  expect(has("お気に入りゲーム")).toBe(true);
  expect(has("アカウント設定")).toBe(true);
  expect(
    target.querySelector('a[href="/account/settings"]')?.hasAttribute("data-sveltekit-reload"),
  ).toBe(false);
  expect(has("Premium")).toBe(false);
  await edit();
  click("保存");
  await waitFor(() => has("プロフィールを保存しました。"));
  expect(requests).toContain("/api/account/profile");
  const body = patch?.body;
  if (!(body instanceof FormData)) throw new Error("FormData がありません");
  expect(body.get("name")).toBe("次郎");
  expect(body.get("profileMessage")).toBe("よろしく");
  expect(target.querySelector("h1")?.textContent).toBe("次郎");
  expect(target.querySelector("form")).toBeNull();
});
test("ゲストは連携を案内し、名前だけを保存する", async () => {
  login({ ...registered, isGuest: true, username: null });
  render();
  await waitFor(() => has("Googleで続ける"));
  expect(has("アカウント設定")).toBe(false);
  expect(has("よろしく")).toBe(false);

  await edit();
  expect(target.querySelector<HTMLInputElement>('[name="username"]')?.readOnly).toBe(true);
  click("保存");
  await waitFor(() => has("プロフィールを保存しました。"));
  expect(requests).toContain("/api/account/guest/name");
  expect(JSON.parse(String(patch?.body))).toEqual({ name: "次郎" });
  expect(target.querySelector("h1")?.textContent).toBe("次郎");
});
test("OAuth の戻り先を履歴に渡して消費する", async () => {
  const destination = { path: "/games/shogi", createdAt: Date.now(), oauthStarted: true };
  sessionStorage.setItem(registrationReturnKey, JSON.stringify(destination));
  render();
  await waitFor(() => goto.mock.calls.length > 0);
  expect(goto).toHaveBeenCalledWith(destination.path, {
    replace: true,
    persistState: true,
    state: { registrationReturn: destination },
  });
  expect(sessionStorage.getItem(registrationReturnKey)).toBeNull();
});
test("決済からの復帰では OAuth の移動を抑え、クエリと照合記録を消費する", async () => {
  page.url.search = "?supporter=return&x=1";
  sessionStorage.setItem("tetraboard:supporter-checkout", "{}");
  sessionStorage.setItem(
    registrationReturnKey,
    JSON.stringify({ path: "/", createdAt: Date.now(), oauthStarted: true }),
  );
  render();
  await waitFor(() => has("よろしく"));
  expect(goto).toHaveBeenCalledTimes(1);
  expect(goto).toHaveBeenCalledWith(
    new URL("https://tetraboard.net/account?x=1"),
    expect.objectContaining({ state: { supporterCheckoutReturn: true } }),
  );
  expect(sessionStorage.getItem("tetraboard:supporter-checkout")).toBeNull();
  expect(has("申込状況")).toBe(false);
});
test("公開ページの選択を受け取り、ゲームごとのモードと絞り込みを復元する", async () => {
  window.history.replaceState(
    { usr: { accountSelection: { game: "four-shogi", modes: { "four-shogi": "doubles" } } } },
    "",
  );
  render();
  await waitFor(() => has("まだ対局履歴がありません。"));
  expect(
    requests.some((path) => path.includes("mode=doubles") && path.includes("game=four-shogi")),
  ).toBe(true);
  expect(requests.some((path) => path.endsWith("/formation-stats"))).toBe(false);
  click("シングルス");
  await waitFor(() => has("完全優勝数") && has("戦法別戦績"));
  click("レート戦");
  await waitFor(() => requests.some((path) => path.includes("filter=rated")));
  click(gameCatalog.shogi.name);
  click(gameCatalog["four-shogi"].name);
  expect(
    target
      .querySelector('[aria-label="プロフィールの対局モード"] [aria-selected="true"]')
      ?.textContent.trim(),
  ).toBe("シングルス");
  expect(requests.filter((path) => path === "/api/account/stats?game=four-shogi")).toHaveLength(1);
});
test("本人が変わると下書きと戦績を取り外し、ログイン切れを渡す", async () => {
  render();
  await edit();
  readSession = () => new Promise(() => {});
  login({ ...registered, profileId: crypto.randomUUID(), name: "花子" });
  flushSync();
  expect(target.querySelector("form")).toBeNull();
  expect(has("太郎")).toBe(false);
  expect(has("戦績")).toBe(false);
  session.current = { status: "signed-out" };
  flushSync();
  expect(goto).toHaveBeenCalledWith("/login", { replace: true, state: { sessionLost: true } });
});

test("ゲストのメニューにはログアウトを出さず、登録者なら表示する", async () => {
  login({ ...registered, isGuest: true });
  component = mount(Menu, { target });
  flushSync();
  expect(has("マイページ")).toBe(true);
  expect(has("ログアウト")).toBe(false);
  login(registered);
  flushSync();
  expect(has("ログアウト")).toBe(true);
  target.querySelector<HTMLElement>("[popover]")!.hidePopover = () => {};
  click("アカウント設定");
  expect(goto).toHaveBeenCalledWith("/account/settings");
});
for (const withX of [false, true]) {
  test(`ゲストのカードと連携ダイアログは${withX ? "3社なら常に1列" : "2社なら幅480px以上で2列"}`, async () => {
    if (withX) providers = ["google", "twitter", "discord"];
    login({ ...registered, isGuest: true });
    render();
    await waitFor(() => has(withX ? "Xで続ける" : "Discordで続ける"));
    await edit();
    target.querySelector<HTMLInputElement>('[name="username"]')!.click();
    await waitFor(() => has("編集に戻る"));
    const buttons = Array.from(target.querySelectorAll("button")).filter(
      (button) => button.textContent.trim() === "Googleで続ける",
    );
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      const grid = button.parentElement!;
      expect(grid.classList.contains("grid-cols-1")).toBe(true);
      expect(grid.classList.contains("@min-[480px]:grid-cols-2")).toBe(!withX);
      expect(Array.from(grid.children, (child) => child.textContent.trim())).toEqual(
        withX
          ? ["Googleで続ける", "Xで続ける", "Discordで続ける"]
          : ["Googleで続ける", "Discordで続ける"],
      );
    }
  });
}
test("ゲストのID変更から連携を開くと、先に名前を保存する", async () => {
  login({ ...registered, isGuest: true });
  render();
  await edit();
  target.querySelector<HTMLInputElement>('[name="username"]')!.click();
  await waitFor(() => has("編集に戻る"));
  const dialog = target.querySelectorAll("dialog")[1]!;
  Array.from(dialog.querySelectorAll("button"))
    .find((b) => b.textContent.includes("Googleで続ける"))!
    .click();
  await waitFor(() => requests.includes("/api/auth/sign-in/social"));
  expect(requests.indexOf("/api/account/guest/name")).toBeLessThan(
    requests.indexOf("/api/auth/sign-in/social"),
  );
  expect(JSON.parse(String(patch?.body))).toEqual({ name: "次郎" });
});
test("本人のバッジと公開設定を表示し、ヘッダー編集の入口では送信しない", async () => {
  if (session.current.status === "signed-in") session.current.user.viewerRef = viewerRef;
  readSession = () => Response.json({ user }, { headers: { "X-Supporter-Viewer-Ref": viewerRef } });
  render();
  await waitFor(() => has("連続4ヶ月"));
  expect(has("公開する")).toBe(true);
  expect(requests).toContain("/api/players/" + registered.profileId + "/header");
  await edit();
  await waitFor(() => !!target.querySelector('[aria-label="ヘッダー画像を選ぶ"]'));
  const before = requests.length;
  target.querySelector<HTMLButtonElement>('[aria-label="ヘッダー画像を選ぶ"]')!.click();
  flushSync();
  expect(requests.length).toBe(before);
});
test("詳細の取得失敗から再試行できる", async () => {
  readSession = () => new Response(null, { status: 503 });
  render();
  await waitFor(() => has("再試行"));
  expect(has("太郎")).toBe(false);
  readSession = () => Response.json({ user });
  click("再試行");
  await waitFor(() => has("よろしく"));
});
for (const merge of [true, false])
  test(
    "ゲスト登録の引き継ぎ " + (merge ? "統合の確認を優先する" : "登録の状態を確認する"),
    async () => {
      if (merge) page.url.search = "?guestMerge=1";
      const flow = {
        registrationId: crypto.randomUUID(),
        secret: "a".repeat(64),
        instanceId: crypto.randomUUID(),
        matchId: crypto.randomUUID(),
        roomId: "12345",
        game: "shogi",
        newToken: "b".repeat(64),
        createdAtMs: Date.now(),
        linkGuest: true,
      };
      sessionStorage.setItem(guestRegistrationKey, JSON.stringify(flow));
      render();
      const checking = () => requests.some((path) => path.startsWith("/api/registrations/"));
      await waitFor(() => (merge ? has("よろしく") : checking()));
      expect(checking()).toBe(!merge);
      expect(has("プロフィールを編集")).toBe(merge);
    },
  );

test("戦績・履歴・戦法別戦績の同時401は1回の本人確認を共有して各取得を一度だけやり直す", async () => {
  window.history.replaceState({ usr: { accountSelection: { game: "four-shogi" } } }, "");
  // 殻と同じ形式で本人を確定し、ページの詳細取得と再確認を区別する。
  await loadSession();
  requests = [];
  const read = globalThis.fetch;
  const failed = new Set<string>();
  const confirmation = Promise.withResolvers<Response>();
  let checks = 0;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === "/api/account/session" && failed.size) {
      checks++;
      return confirmation.promise;
    }
    if (
      /^\/api\/account\/(stats|matches|four-shogi\/formation-stats)/.test(path) &&
      !failed.has(path)
    ) {
      failed.add(path);
      return new Response(null, { status: 401 });
    }
    return read(input, init);
  }, original);
  render();
  try {
    await waitFor(() => failed.size === 3 && checks > 0);
  } finally {
    confirmation.resolve(Response.json({ user }));
  }
  await waitFor(
    () =>
      has("完全優勝数") &&
      has("まだ対局履歴がありません。") &&
      !!target.querySelector('[aria-label="戦法一覧"]'),
  );
  expect(checks).toBe(1);
  for (const path of failed) expect(requests.filter((request) => request === path)).toHaveLength(1);
});

test("401の再確認で同じ本人の名前が変わっても再取得し、2回目の401は手動の再試行にする", async () => {
  const read = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === "/api/account/stats") {
      calls++;
      user = { ...user, name: "次郎" };
      return new Response(null, { status: 401 });
    }
    return read(input, init);
  }, original);
  render();
  await waitFor(() => has("次郎") && has("戦績を取得できませんでした。"));
  expect(calls).toBe(2);
});

test("進行中の本人確認でログイン切れが分かれば401の取得をやり直さない", async () => {
  render();
  await waitFor(() => has("まだ対局履歴がありません。"));
  const confirmation = Promise.withResolvers<Response>();
  let checks = 0;
  readSession = () => {
    checks++;
    return confirmation.promise;
  };
  const checking = loadSession(fetch, true);
  let calls = 0;
  const read = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("filter=human")) {
      calls++;
      return new Response(null, { status: 401 });
    }
    return read(input, init);
  }, original);
  try {
    click("対人戦");
    await waitFor(() => calls === 1);
    await Bun.sleep(0);
  } finally {
    confirmation.resolve(Response.json({ user: null }));
  }
  await checking;
  await waitFor(() => session.current.status === "signed-out");
  expect(checks).toBe(1);
  expect(calls).toBe(1);
  expect(goto).toHaveBeenCalledWith("/login", { replace: true, state: { sessionLost: true } });
});

test("本人の棋譜からマイページへ戻るとゲーム・モード・絞り込みが戻る", async () => {
  const { default: Replay } = await import("../src/lib/components/room/MatchReplayPage.svelte");
  const { detail, events } = await Bun.file(
    new URL("../../../test-fixtures/matches/shogi-doubles.json", import.meta.url),
  ).json();
  const { id, startedAtMs, endedAtMs, participants } = detail;
  const summary = {
    id,
    startedAtMs,
    endedAtMs,
    participants,
    game: "four-shogi",
    mode: "doubles",
    result: detail.game.result,
  };
  const path = "/account/matches/" + id;
  const read = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), page.url);
    if (
      url.pathname === "/api/account/matches" &&
      url.searchParams.get("filter") === "human" &&
      url.searchParams.get("mode") === "doubles" &&
      url.searchParams.get("game") === "four-shogi"
    )
      return Response.json({ matches: [summary], filter: "human", nextCursor: null });
    if (url.pathname === "/api" + path) return Response.json({ match: detail });
    if (url.pathname === "/api" + path + "/replay")
      return Response.json({
        matchId: id,
        ...detail.replay,
        events: events.map((event: object, index: number) =>
          "index" in event ? event : { event, index },
        ),
        nextCursor: null,
      });
    return read(input, init);
  }, original);
  render();
  await waitFor(() => has("まだ対局履歴がありません。"));
  click("四人将棋");
  click("ダブルス");
  click("対人戦");
  await waitFor(() => has("棋譜を見る"));
  const selected = page.state;
  target.querySelector<HTMLAnchorElement>('a[href="' + path + '"]')!.click();
  expect(goto).toHaveBeenLastCalledWith(path, { state: selected });
  await unmount(component);
  component = mount(Replay, { target, props: { matchId: id, position: null, publicView: false } });
  await waitFor(() => has("ルーム"));
  click("ルーム");
  const back = target.querySelector<HTMLAnchorElement>('a[href="/account"]')!;
  expect(back.textContent.trim()).toBe("マイページへ戻る");
  goto.mockClear();
  back.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
  expect(goto).not.toHaveBeenCalled();
  back.click();
  expect(goto).toHaveBeenCalledWith("/account", { state: selected });
  await unmount(component);
  render();
  await waitFor(() => has("棋譜を見る"));
  expect(
    target
      .querySelector('[aria-label="プロフィールのゲーム"] [aria-pressed="true"]')
      ?.textContent.trim(),
  ).toBe("四人将棋");
  expect(
    Array.from(target.querySelectorAll('[role="tab"][aria-selected="true"]'), (tab) =>
      tab.textContent.trim(),
    ),
  ).toEqual(["ダブルス", "対人戦"]);
});

test("枠の保存より前に始まった取得が遅れて完了しても、保存した設定を保つ", async () => {
  const { watchFrame } = await import("../src/lib/client/headerData.ts");
  const { default: Setting } = await import("../src/lib/components/account/FrameSetting.svelte");
  const previous = Promise.withResolvers<Response>();
  const result = (enabled: boolean) => Response.json({ viewerRef, available: true, enabled });
  let reads = 0;
  globalThis.fetch = Object.assign(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") return result(true);
    return ++reads === 1 ? result(false) : previous.promise;
  }, original);
  let enabled: boolean | undefined;
  const stop = watchFrame(viewerRef, (value) => {
    enabled = value?.enabled;
  });
  component = mount(Setting, { target, props: { viewer: viewerRef } });
  try {
    await waitFor(() => !!target.querySelector('[role="switch"]'));
    window.dispatchEvent(new Event("focus"));
    expect(reads).toBe(2);
    const toggle = target.querySelector<HTMLInputElement>('[role="switch"]')!;
    toggle.click();
    await waitFor(() => has("金色の枠を表示しています。"));
    expect(enabled).toBe(true);
    previous.resolve(result(false));
    await Bun.sleep(0);
    flushSync();
    expect(enabled).toBe(true);
    expect(toggle.checked).toBe(true);
  } finally {
    stop();
  }
});

const camera = () => target.querySelector<HTMLButtonElement>('[aria-label="ヘッダー画像を選ぶ"]');
const displayed = () =>
  target.querySelector<HTMLImageElement>('img[alt="プロフィールのヘッダー画像"]');
const preview = () => target.querySelector<HTMLImageElement>('img[alt="ヘッダー画像のプレビュー"]');
const removeHeader = () =>
  target.querySelector<HTMLButtonElement>('[aria-label="ヘッダー画像を削除"]');
async function editHeader() {
  if (session.current.status === "signed-in") session.current.user.viewerRef = viewerRef;
  readSession = () => Response.json({ user }, { headers: { "X-Supporter-Viewer-Ref": viewerRef } });
  render();
  await edit();
}
function expectLocked() {
  const dialog = target.querySelector("dialog")!;
  expect(dialog.getAttribute("aria-busy")).toBe("true");
  const cancel = new Event("cancel", { cancelable: true });
  dialog.dispatchEvent(cancel);
  expect(cancel.defaultPrevented).toBe(true);
  dialog.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click();
  expect(dialog.open).toBe(true);
  expect(dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  dialog
    .querySelector("form")!
    .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  expect(patch).toBeUndefined();
}

test("ヘッダーの中央を切り抜き、変換・保存中は閉じる操作とプロフィール保存を止め、成功後に公開画像を読み直す", async () => {
  const result = Promise.withResolvers<Response>();
  let data: FormData | undefined;
  const version = crypto.randomUUID();
  header = (init) => {
    if (init?.method !== "POST")
      return Response.json({ viewerRef, hasImage: false, canReplace: true, version: null });
    data = init.body as FormData;
    return result.promise;
  };
  await editHeader();
  await waitFor(() => !!camera());
  const previous = globalThis.createImageBitmap;
  const close = mock(() => {});
  globalThis.createImageBitmap = mock(
    async () => ({ width: 800, height: 600, close }) as ImageBitmap,
  );
  const canvas = document.createElement("canvas");
  const drawImage = mock(() => {});
  const getImageData = mock(() => ({}));
  spyOn(canvas, "getContext").mockReturnValue({
    drawImage,
    getImageData,
  } as unknown as CanvasRenderingContext2D);
  const create = document.createElement.bind(document);
  spyOn(document, "createElement").mockImplementation((tag: string) =>
    tag === "canvas" ? canvas : create(tag),
  );
  mock.module("../src/lib/client/images/webpEncoder.ts", () => ({
    encodeWebp: async () => new Blob(["converted"], { type: "image/webp" }),
  }));
  try {
    const input = target.querySelector<HTMLInputElement>(
      'input[accept="image/jpeg,image/png,image/webp"]',
    )!;
    const open = spyOn(input, "click");
    camera()!.click();
    expect(open).toHaveBeenCalledTimes(1);
    Object.defineProperty(input, "files", {
      value: [new File(["x"], "a.png", { type: "image/png" })],
    });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    flushSync();
    expect(has("ヘッダー画像を変換しています…")).toBe(true);
    expectLocked();
    await waitFor(() => !!preview());
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 200, 800, 200, 0, 0, 1200, 300);
    expect(getImageData).toHaveBeenCalledWith(0, 0, 1200, 300);
    expect(close).toHaveBeenCalledTimes(1);
    const temporary = preview()!.src;
    click("ヘッダー画像を保存");
    expectLocked();
    expect(JSON.parse(String(data!.get("operation")))).toEqual({
      action: "replace",
      viewerRef,
      version: null,
      operationId: expect.stringMatching(/^[a-f0-9-]{14}7[a-f0-9-]{21}$/),
    });
    const file = data!.get("image") as File;
    expect(file.name).toBe("header.webp");
    expect(file.type).toBe("image/webp");
    expect(await file.text()).toBe("converted");
    imageUrl = "/api/players/" + registered.profileId + "/header/" + version;
    result.resolve(Response.json({ viewerRef, hasImage: true, canReplace: true, version }));
    await waitFor(() => !!displayed() && has("ヘッダー画像を保存しました。"));
    expect(preview()!.src).toBe(displayed()!.src);
    expect(preview()!.src).not.toBe(temporary);
    expect(target.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
  } finally {
    globalThis.createImageBitmap = previous;
  }
});

test("ヘッダーの設定を再取得し、削除失敗後は同じ操作 ID で再試行する", async () => {
  const version = crypto.randomUUID();
  imageUrl = "/api/players/" + registered.profileId + "/header/" + version;
  const writes: FormData[] = [];
  let reads = 0;
  header = (init) => {
    if (init?.method !== "POST") {
      if (++reads === 1) return new Response(null, { status: 503 });
      return Response.json({ viewerRef, hasImage: true, canReplace: true, version });
    }
    writes.push(init.body as FormData);
    if (writes.length === 1) return new Response(null, { status: 500 });
    imageUrl = null;
    return Response.json({
      viewerRef,
      hasImage: false,
      canReplace: true,
      version: crypto.randomUUID(),
    });
  };
  await editHeader();
  await waitFor(() => has("ヘッダー画像の設定を取得できませんでした。") && !!displayed());
  click("再試行");
  await waitFor(() => !!removeHeader());
  removeHeader()!.click();
  flushSync();
  expect(has("保存するとヘッダー画像を削除します。")).toBe(true);
  expect(preview()).toBeNull();
  click("ヘッダー画像を保存");
  await waitFor(() => has("ヘッダー画像を保存できませんでした。もう一度お試しください。"));
  expect(displayed()).not.toBeNull();
  click("ヘッダー画像を保存");
  await waitFor(() => has("ヘッダー画像を削除しました。") && !displayed());
  expect(writes).toHaveLength(2);
  expect(writes[0]!.has("image")).toBe(false);
  expect(writes[0]!.get("operation")).toBe(writes[1]!.get("operation"));
  expect(JSON.parse(String(writes[0]!.get("operation")))).toMatchObject({
    action: "remove",
    viewerRef,
    version,
  });
});

test("本人の再確認中はヘッダーの下書きを保持し、本人が変われば破棄する", async () => {
  header = () =>
    Response.json({ viewerRef, hasImage: true, canReplace: true, version: crypto.randomUUID() });
  await editHeader();
  await waitFor(() => !!removeHeader());
  removeHeader()!.click();
  const pending = Promise.withResolvers<Response>();
  readSession = () => pending.promise;
  const check = loadSession(fetch, true);
  flushSync();
  const save = () =>
    Array.from(target.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "ヘッダー画像を保存",
    );
  expect(save()?.disabled).toBe(true);
  pending.resolve(Response.json({ user }, { headers: { "X-Supporter-Viewer-Ref": viewerRef } }));
  await check;
  await waitFor(() => save()?.disabled === false);
  login({ ...registered, profileId: crypto.randomUUID(), name: "別人" });
  flushSync();
  expect(target.querySelector("dialog")).toBeNull();
  expect(save()).toBeUndefined();
});

test("canReplace が false でも非公開のヘッダー画像を表示せずに削除できる", async () => {
  const version = crypto.randomUUID();
  imageUrl = "/api/players/" + registered.profileId + "/header/" + version;
  const writes: FormData[] = [];
  header = (init) => {
    if (init?.method === "POST") {
      writes.push(init.body as FormData);
      imageUrl = null;
    }
    return Response.json({ viewerRef, hasImage: !writes.length, canReplace: false, version });
  };
  await editHeader();
  await waitFor(() => !!displayed() && !!removeHeader());
  expect(has("保存済みの画像は非公開です。ここから削除できます。")).toBe(true);
  expect(preview()).toBeNull();
  expect(removeHeader()!.closest("fieldset")!.querySelectorAll("button")).toHaveLength(1);
  removeHeader()!.click();
  flushSync();
  expect(has("保存するとヘッダー画像を削除します。")).toBe(true);
  click("ヘッダー画像を保存");
  await waitFor(() => has("ヘッダー画像を削除しました。"));
  expect(writes).toHaveLength(1);
  expect(writes[0]!.has("image")).toBe(false);
  expect(JSON.parse(String(writes[0]!.get("operation")))).toMatchObject({
    action: "remove",
    viewerRef,
    version,
  });
  expect(removeHeader()).toBeNull();
});

test("canReplace が false で画像がなければ資格の説明だけを表示する", async () => {
  header = () => Response.json({ viewerRef, hasImage: false, canReplace: false, version: null });
  await editHeader();
  await waitFor(() => has("画像を設定できるのはサポーターの資格がある間です。"));
  const settings = Array.from(target.querySelectorAll("dialog fieldset")).find((field) =>
    field.querySelector("legend")?.textContent.includes("ヘッダー画像"),
  );
  expect(settings?.querySelectorAll("button")).toHaveLength(0);
  expect(preview()).toBeNull();
});

test("ヘッダー設定の本人が一致しない場合は一度だけ本人を再確認する", async () => {
  let reads = 0;
  header = () => {
    reads++;
    return Response.json({ viewerRef: "other", hasImage: false, canReplace: true, version: null });
  };
  await editHeader();
  await waitFor(() => reads >= 2);
  await Bun.sleep(0);
  expect(reads).toBe(2);
  expect(camera()).toBeNull();
});

test("設定の競合時は下書きを残し、新しい版と操作 ID で保存する", async () => {
  let version = crypto.randomUUID();
  const writes: { version: string; operationId: string }[] = [];
  header = (init) => {
    if (init?.method === "POST") {
      writes.push(JSON.parse(String((init.body as FormData).get("operation"))));
      if (writes.length === 1) {
        version = crypto.randomUUID();
        return new Response(null, { status: 409 });
      }
    }
    return Response.json({ viewerRef, hasImage: writes.length < 2, canReplace: true, version });
  };
  await editHeader();
  await waitFor(() => !!removeHeader());
  removeHeader()!.click();
  flushSync();
  click("ヘッダー画像を保存");
  await waitFor(() => has("設定が更新されました。") && has("保存するとヘッダー画像を削除します。"));
  click("ヘッダー画像を保存");
  await waitFor(() => has("ヘッダー画像を削除しました。"));
  expect(writes[1]!.version).toBe(version);
  expect(writes[1]!.operationId).not.toBe(writes[0]!.operationId);
});
