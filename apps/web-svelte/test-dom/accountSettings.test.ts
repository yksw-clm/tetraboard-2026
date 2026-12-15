/// <reference types="@sveltejs/kit" />
import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { mount, unmount, flushSync } from "svelte";
import { session, loadSession } from "../src/lib/client/session.svelte.ts";
import {
  rememberLinkAttempt,
  readLinkAttempt,
  linkResultMessages,
  loginProvidersPath,
} from "../src/lib/client/loginProviders.ts";
import { mockKit } from "./kit.ts";
import { load } from "../src/routes/account/+page.ts";

const page = { url: new URL("https://tetraboard.net/account/settings"), state: {}, data: {} };
const goto = mock(async (_path: string, options?: { state?: object }) => {
  page.state = options?.state ?? {};
});
mockKit(page, { goto });
const { default: Settings } = await import("../src/routes/account/settings/+page.svelte");
const { default: Deletion } = await import("../src/routes/account/deletion/+page.svelte");
const { default: Account } = await import("../src/routes/account/+page.svelte");
const target = document.createElement("div");
const user = {
  profileId: crypto.randomUUID(),
  profileCompleted: true,
  name: "太郎",
  username: "taro",
  avatarUrl: null,
};
const attemptId = crypto.randomUUID();
const receiptKey = "tetraboard:deletion-receipt";
const original = globalThis.fetch;
let component: ReturnType<typeof mount> | undefined;
let requests: { path: string; init?: RequestInit }[];
let respond: (path: string, init?: RequestInit) => Response | Promise<Response>;
const list = (providers = ["google"]) => Response.json({ profileId: user.profileId, providers });
const failure = () => Response.json({ message: "失敗しました" }, { status: 500 });
const calls = (path: string) => requests.filter((r) => r.path === path);
const deletion = "/api/account/deletion/";
const link = loginProvidersPath + "/link";
const has = (text: string) => target.textContent.includes(text);
function button(text: string) {
  const found = Array.from(target.querySelectorAll("button")).find(
    (b) => b.textContent.trim() === text,
  );
  if (!found) throw Error(text + " がありません。" + target.textContent);
  return found;
}
async function wait(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++) await Bun.sleep(5);
  expect(check()).toBe(true);
}
const see = (text: string) => wait(() => has(text));
function render(route: typeof Settings | typeof Deletion | typeof Account = Settings) {
  component = mount(route, { target });
  flushSync();
}
beforeEach(() => {
  session.current = { status: "signed-in", user };
  page.url = new URL("https://tetraboard.net/account/settings");
  page.data = {};
  page.state = {};
  goto.mockClear();
  requests = [];
  respond = () => list();
  document.body.append(target);
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    requests.push({ path, init });
    if (path === "/api/account/session") return Response.json({ user });
    return respond(path, init);
  }, original);
});
afterEach(async () => {
  if (component) await unmount(component);
  component = undefined;
  target.remove();
  globalThis.fetch = original;
  mock.restore();
  sessionStorage.removeItem(receiptKey);
  sessionStorage.removeItem("tetraboard:login-provider-link");
  session.current = { status: "loading" };
});
test("未ログインと認証喪失を区別してログインへ置換する", async () => {
  session.current = { status: "signed-out" };
  render();
  await wait(() => goto.mock.calls.length > 0);
  expect(goto).toHaveBeenCalledWith("/login", { replace: true, state: { sessionLost: false } });
  session.current = { status: "signed-in", user };
  await see("Googleで連携済み");
  session.current = { status: "signed-out" };
  await wait(() => goto.mock.calls.length === 2);
  expect(goto).toHaveBeenCalledWith("/login", { replace: true, state: { sessionLost: true } });
});
for (const [guest, complete, query, path] of [
  [true, true, "", "/account"],
  [false, true, "?guestMerge=1", "/account?guestMerge=1"],
  [false, false, "?guestMerge=1", "/account/setup?guestMerge=1"],
  [false, false, "", "/account/setup"],
] as const)
  test("設定の本人分岐 " + path, async () => {
    session.current = {
      status: "signed-in",
      user: { ...user, isGuest: guest, profileCompleted: complete },
    };
    page.url.search = query;
    render();
    await wait(() => goto.mock.calls.length > 0);
    expect(goto).toHaveBeenCalledWith(path, { replace: true });
    expect(calls(loginProvidersPath)).toHaveLength(query || guest ? 0 : 1);
    expect(has("アカウントの削除")).toBe(false);
  });
test("一覧の確認中は削除カードを隠し、失敗後に再読み込みできる", async () => {
  const pending = Promise.withResolvers<Response>();
  respond = (path) => (path === loginProvidersPath ? pending.promise : failure());
  render();
  await see("ログイン方法を読み込んでいます");
  expect(has("アカウントの削除")).toBe(false);
  pending.resolve(failure());
  await see("再読み込み");
  expect(target.querySelector('[role="alert"]')?.textContent).toContain(
    "ログイン方法を確認できませんでした",
  );
  expect(
    target.querySelector('a[href="/account/deletion"]')?.hasAttribute("data-sveltekit-reload"),
  ).toBe(false);
  respond = () => list();
  button("再読み込み").click();
  await see("Googleで連携済み");
  expect(button("Googleで連携済み").disabled).toBe(true);
  expect(has("Xを連携する")).toBe(false);
  expect(calls(loginProvidersPath)[0]?.init?.headers).toEqual({
    "X-Account-Profile-Id": user.profileId,
  });
});
test("X だけが連携済みの場合の案内と本人変更時の破棄", async () => {
  respond = (path) =>
    path === "/api/login-providers" ? list(["google", "twitter", "discord"]) : list(["twitter"]);
  render();
  await see("Xが使えないときに備えて");
  expect(button("Xで連携済み").disabled).toBe(true);
  button("Googleを連携する").click();
  await see("連携を開始できませんでした");
  const profileId = crypto.randomUUID();
  respond = () => Response.json({ profileId, providers: ["discord"] });
  session.current = { status: "signed-in", user: { ...user, profileId } };
  await see("Discordで連携済み");
  expect(has("連携を開始できませんでした")).toBe(false);
  expect(has("Xが使えない")).toBe(false);
});
for (const [code, path] of [
  ["guest_merge_pending", "/account?guestMerge=1"],
  ["profile_setup_required", "/account/setup"],
] as const)
  test("409 " + code, async () => {
    respond = () =>
      calls(loginProvidersPath).length > 1
        ? new Promise<Response>(() => {})
        : Response.json({ profileId: user.profileId, code }, { status: 409 });
    render();
    await wait(() => goto.mock.calls.length > 0);
    expect(goto).toHaveBeenCalledWith(path, { replace: true });
    expect(has("アカウントの削除")).toBe(false);
    expect(calls("/api/account/session")).toHaveLength(code === "profile_setup_required" ? 1 : 0);
  });
test("401 で本人を再確認し、一覧だけ自動再取得する", async () => {
  respond = (path) =>
    path === link || (path === loginProvidersPath && calls(path).length === 1)
      ? new Response(null, { status: 401 })
      : list();
  render();
  await see("Discordを連携する");
  expect(calls(loginProvidersPath)).toHaveLength(2);
  button("Discordを連携する").click();
  await see("連携を開始できませんでした");
  expect(calls(link)).toHaveLength(1);
  expect(calls("/api/account/session")).toHaveLength(2);
});
test("再確認中に古くなった一覧を捨て、同じ本人でも取り直す", async () => {
  const first = Promise.withResolvers<Response>();
  respond = (path) =>
    path === loginProvidersPath && calls(path).length === 1 ? first.promise : list(["discord"]);
  render();
  await see("ログイン方法を読み込んでいます");
  await loadSession(fetch, true);
  flushSync();
  first.resolve(list());
  await see("Discordで連携済み");
  expect(calls(loginProvidersPath)).toHaveLength(2);
});
test("ページを離れると開始を中断し、履歴から復帰したら再確認する", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  const post = Promise.withResolvers<Response>();
  respond = (path) => (path === link ? post.promise : list());
  render();
  await see("Discordを連携する");
  button("Discordを連携する").click();
  flushSync();
  window.dispatchEvent(new Event("pagehide"));
  expect(calls(link)[0]?.init?.signal?.aborted).toBe(true);
  post.resolve(
    Response.json({
      status: "redirect",
      attemptId,
      url: "https://discord.com/api/oauth2/authorize",
    }),
  );
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await wait(() => calls(loginProvidersPath).length === 2);
  expect(calls("/api/account/session")).toHaveLength(1);
  expect(assign).not.toHaveBeenCalled();
  expect(button("Discordを連携する").disabled).toBe(false);
});
test("開始時に連携済みなら一覧を取り直して結果を照合する", async () => {
  respond = (path) =>
    path === link
      ? Response.json({ status: "already_linked" })
      : calls(link).length
        ? list(["google", "discord"])
        : list();
  render();
  await see("Discordを連携する");
  button("Discordを連携する").click();
  await see(linkResultMessages.already_linked);
  expect(button("Discordで連携済み").disabled).toBe(true);
});
test("異なる試行の結果では記録を消費しない", async () => {
  rememberLinkAttempt(attemptId, user.profileId, "google");
  page.state = { loginProviderResult: "linked", loginProviderAttemptId: crypto.randomUUID() };
  render();
  await see("Googleで連携済み");
  expect(has(linkResultMessages.linked)).toBe(false);
  expect(readLinkAttempt()?.id).toBe(attemptId);
});
test("認可 URL を検査し、試行記録を保存して移動する", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  let url = "https://discord.com/other";
  respond = (path) =>
    path === link ? Response.json({ status: "redirect", attemptId, url }) : list();
  render();
  await see("Discordを連携する");
  button("Discordを連携する").click();
  await see("連携を開始できませんでした");
  expect(assign).not.toHaveBeenCalled();
  expect(readLinkAttempt()).toBeNull();
  url = "https://discord.com/api/oauth2/authorize?state=test";
  button("Discordを連携する").click();
  await wait(() => assign.mock.calls.length > 0);
  expect(assign).toHaveBeenCalledWith(url);
  expect(calls(link)[0]?.init).toMatchObject({
    method: "POST",
    redirect: "error",
    body: JSON.stringify({ provider: "discord", profileId: user.profileId }),
  });
  expect(readLinkAttempt()).toEqual({
    id: attemptId,
    identity: user.profileId,
    provider: "discord",
  });
  expect(button("Discordを連携する").disabled).toBe(true);
});
for (const result of [
  "linked",
  "already_linked",
  "unavailable",
  "in_use",
  "cancelled",
  "restart",
] as const)
  test("連携復帰 " + result, async () => {
    rememberLinkAttempt(attemptId, user.profileId, result === "unavailable" ? "discord" : "google");
    page.url = new URL(
      "/account?linkResult=" +
        (result === "unavailable" ? "linked" : result) +
        "&linkAttempt=" +
        attemptId,
      page.url,
    );
    page.data = { passThroughRouteIds: [], ...(await load({ url: page.url, setHeaders() {} })) };
    render(Account);
    await wait(() => goto.mock.calls.length > 0);
    expect(goto).toHaveBeenCalledWith("/account/settings", {
      replace: true,
      persistState: true,
      state: {
        loginProviderResult: page.url.searchParams.get("linkResult"),
        loginProviderAttemptId: attemptId,
      },
    });
    await unmount(component!);
    page.url = new URL("/account/settings", page.url);
    page.data = {};
    render();
    await see(linkResultMessages[result]);
    expect(readLinkAttempt()).toBeNull();
    expect(target.querySelector('[role="status"]')?.textContent).toContain(
      linkResultMessages[result],
    );
  });
for (const query of [
  "linkResult=other",
  "linkResult=linked&guestMerge=1",
  "linkResult=linked&linkResult=linked",
  "linkResult=linked&extra=1",
])
  test("連携に置換しない " + query, async () => {
    page.url = new URL("/account?" + query, page.url);
    page.data = { passThroughRouteIds: [], ...(await load({ url: page.url, setHeaders() {} })) };
    session.current = { status: "signed-out" };
    render(Account);
    await wait(() => goto.mock.calls.length > 0);
    expect(goto.mock.calls[0]?.[0]).toBe("/login");
  });

for (const suffix of ["", "&linkAttempt=invalid"]) {
  test("有効な操作の印がなくても設定へ移り、結果の照合は行わない " + suffix, async () => {
    page.url = new URL("/account?linkResult=linked" + suffix, page.url);
    page.data = await load({ url: page.url, setHeaders() {} });
    render(Account);
    await wait(() => goto.mock.calls.length > 0);
    expect(goto).toHaveBeenCalledWith("/account/settings", {
      replace: true,
      persistState: true,
      state: { loginProviderResult: "linked", loginProviderAttemptId: null },
    });
  });
}

function deletionPage(query = "") {
  page.url = new URL("/account/deletion" + query, page.url);
  render(Deletion);
}
test("退会は未ログインならログインへのリンクを表示する", async () => {
  session.current = { status: "signed-out" };
  deletionPage();
  await see("登録した方法でログイン");
  expect(target.querySelector('a[href="/login"]')).not.toBeNull();
  expect(calls(deletion + "confirmation")).toHaveLength(0);
});
test("登録方法での再認証で許可しない origin を拒否する", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  let url = "https://accounts.google.com.example.org/";
  respond = (path) => Response.json(path.endsWith("/reauth") ? { url } : { verified: false });
  deletionPage();
  await see("登録した方法で再認証");
  button("登録した方法で再認証").click();
  await see("再認証を開始できません。");
  expect(assign).not.toHaveBeenCalled();
  url = "https://accounts.google.com/oauth";
  button("登録した方法で再認証").click();
  await wait(() => assign.mock.calls.length === 1);
  expect(assign).toHaveBeenCalledWith(url);
  expect(calls(deletion + "reauth")[0]?.init?.method).toBe("POST");
});
test("退室を確認してから追加した方法で再認可し、失敗したら確認し直す", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  const url = "https://x.com/i/oauth2/authorize";
  respond = (path) =>
    path.endsWith("/reauth-provider")
      ? calls(path).length === 1
        ? failure()
        : Response.json({ url })
      : Response.json({
          verified: true,
          seated: calls(path).length === 1,
          additionalProvider: "twitter",
        });
  deletionPage();
  await see("退室後に確認");
  button("退室後に確認").click();
  await see("追加したXで再認可");
  button("追加したXで再認可").click();
  await see("失敗しました");
  expect(calls(deletion + "confirmation")).toHaveLength(3);
  button("追加したXで再認可").click();
  await wait(() => assign.mock.calls.length > 0);
  expect(assign).toHaveBeenCalledWith(url);
  expect(calls(deletion + "reauth-provider")[0]?.init?.method).toBe("POST");
});
test("再認証した本人が異なる場合は再認証ボタンを無効にする", async () => {
  respond = () => Response.json({ changedAccount: true, verified: false });
  deletionPage();
  await see("再認証したアカウントが削除対象と異なります");
  expect(button("登録した方法で再認証").disabled).toBe(true);
});
function checkDeletion() {
  target.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
  flushSync();
}
test("確認後だけ削除でき、受付番号で10秒ごとに確認して完了後に閉じる", async () => {
  const intervals = spyOn(globalThis, "setInterval");
  const clear = spyOn(globalThis, "clearInterval");
  respond = (path) => {
    if (path.endsWith("/confirmation")) return Response.json({ verified: true });
    if (path.endsWith("/confirm")) return Response.json({ receipt: "abc" });
    return Response.json({ status: calls(path).length === 1 ? "processing" : "complete" });
  };
  deletionPage();
  await see("削除対象と残る棋譜");
  expect(button("アカウントを削除").disabled).toBe(true);
  checkDeletion();
  expect(button("アカウントを削除").disabled).toBe(false);
  button("アカウントを削除").click();
  await see("退会手続きは処理中です。");
  expect(calls(deletion + "confirm")[0]?.init).toMatchObject({
    method: "POST",
    body: '{"confirm":true}',
  });
  expect(sessionStorage.getItem(receiptKey)).toBe("abc");
  expect(session.current.status).toBe("signed-out");
  expect(calls(deletion + "status")[0]?.init).toMatchObject({
    method: "POST",
    body: '{"receipt":"abc"}',
  });
  const index = intervals.mock.calls.findIndex((call) => call[1] === 10000);
  expect(index).toBeGreaterThanOrEqual(0);
  const tick = intervals.mock.calls[index]![0] as () => void;
  tick();
  await see("アカウントの削除が完了しました。");
  button("確認を閉じる").click();
  await see("登録した方法でログイン");
  expect(clear).toHaveBeenCalledWith(intervals.mock.results[index]!.value);
  expect(sessionStorage.getItem(receiptKey)).toBeNull();
});
test("受付番号があればログイン前でも状況を取得する", async () => {
  sessionStorage.setItem(receiptKey, "xyz");
  session.current = { status: "signed-out" };
  respond = () => Response.json({ status: "complete" });
  deletionPage();
  await see("確認を閉じる");
  expect(calls(deletion + "status")[0]?.init?.body).toBe('{"receipt":"xyz"}');
  expect(has("削除手続きをやめる")).toBe(false);
});
test("削除に失敗したら再確認し、チェックを戻す", async () => {
  respond = (path) => (path.endsWith("/confirm") ? failure() : Response.json({ verified: true }));
  deletionPage();
  await see("削除対象と残る棋譜");
  checkDeletion();
  button("アカウントを削除").click();
  await see("失敗しました");
  expect(calls(deletion + "confirmation")).toHaveLength(2);
  expect(button("アカウントを削除").disabled).toBe(true);
  expect(target.querySelector<HTMLInputElement>("input")?.checked).toBe(false);
});
test("削除の取り消しに失敗しても再度取り消せる", async () => {
  respond = (path) =>
    path.endsWith("/cancel") && calls(path).length === 1 ? failure() : Response.json({});
  deletionPage();
  await see("削除手続きをやめる");
  button("削除手続きをやめる").click();
  await see("失敗しました");
  expect(goto).not.toHaveBeenCalled();
  button("削除手続きをやめる").click();
  await wait(() => goto.mock.calls.length > 0);
  expect(goto).toHaveBeenCalledWith("/account");
  expect(calls(deletion + "cancel")[0]?.init?.method).toBe("POST");
});
for (const [query, text] of [
  ["error", "再認証が完了しませんでした"],
  ["providerReauth=cancelled", "追加したログイン方法の認可を中止しました"],
  ["providerReauth=restart", "追加したログイン方法の再認可が完了しませんでした"],
  ["providerReauth=unavailable", "追加したログイン方法の再認可が完了しませんでした"],
] as const)
  test("退会の復帰 " + query, async () => {
    deletionPage("?" + query);
    await see(text);
    expect(target.querySelector('[role="alert"]')?.textContent).toContain(text);
  });
