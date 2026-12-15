/// <reference types="@sveltejs/kit" />
import { mock, expect, test, beforeEach, afterEach, spyOn } from "bun:test";
import { mount, unmount, flushSync } from "svelte";
import { reactiveProps } from "./testProps.svelte.ts";
import { session } from "../src/lib/client/session.svelte.ts";
import { registrationReturnKey } from "../src/lib/client/registrationReturn.ts";
import { guestRegistrationKey } from "../src/lib/client/guestRegistration.ts";
const page = reactiveProps({
  url: new URL("https://tetraboard.net/login"),
  state: {} as Record<string, unknown>,
  data: { passThroughRouteIds: [] as string[] },
});
const goto = mock(async () => {});
mock.module("$app/paths", () => ({ match: async () => ({ id: "/games/[gameId=lobbyGame]" }) }));
mock.module("$app/state", () => ({ page, navigating: {} }));
mock.module("$app/navigation", () => ({ goto }));
const { default: Login } = await import("../src/routes/login/+page.svelte");
const target = document.createElement("div");
let component: ReturnType<typeof mount>;
const original = globalThis.fetch;
const user = { profileCompleted: true, name: "太郎", avatarUrl: null };
const saved = () => ({
  path: "/games/shogi",
  createdAt: Date.now(),
  oauthStarted: true,
  entry: { intent: "join", mode: "singles", name: "太郎", roomCode: "23456" },
});
let requests: Record<string, unknown>[];
let registration: Record<string, unknown>;
beforeEach(() => {
  sessionStorage.clear();
  session.current = { status: "signed-out" };
  page.state = {};
  goto.mockClear();
  document.body.append(target);
  requests = [];
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === "/api/login-providers")
      return Response.json({ providers: ["google", "twitter", "discord"] });
    if (path === "/api/account/session") return Response.json({ user: null });
    if (path.startsWith("/api/registrations/")) return Response.json(registration);
    if (path === "/api/auth/sign-in/social") requests.push(JSON.parse(String(init?.body)));
    return Response.json({ message: "開始できません" }, { status: 400 });
  }, original);
});
afterEach(async () => {
  if (component) await unmount(component);
  target.remove();
  globalThis.fetch = original;
  mock.restore();
  sessionStorage.clear();
});
function render(search = "") {
  page.url = new URL("https://tetraboard.net/login" + search);
  component = mount(Login, { target });
  flushSync();
}
async function waitFor(value: string) {
  for (let i = 0; i < 60 && !target.textContent?.includes(value); i++) await Bun.sleep(5);
  expect(target.textContent).toContain(value);
}
function click(text: string) {
  const button = [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
  expect(button).toBeDefined();
  button!.click();
}
test("ゲストに登録の利点とセッション切れ、3つの方法を示し元の画面に戻す", async () => {
  session.current = { status: "signed-in", user: { ...user, isGuest: true } };
  page.state = { sessionLost: true };
  const destination = saved();
  sessionStorage.setItem(registrationReturnKey, JSON.stringify(destination));
  render();
  await waitFor("Xで続ける");
  for (const text of [
    "登録・ログイン",
    "バッジを集めよう",
    "自分の戦績を残そう",
    "棋譜を振り返ろう",
    "ログイン状態が失われました",
    "Discordで続ける",
  ])
    expect(target.textContent).toContain(text);
  click("元の画面へ戻る");
  await Promise.resolve();
  expect(goto).toHaveBeenCalledWith(destination.path, {
    replace: true,
    persistState: true,
    state: { registrationReturn: destination },
  });
  expect(sessionStorage.getItem(registrationReturnKey)).toBeNull();
});
test.each([
  ["email_not_found", "Discordからメールアドレス"],
  ["account_not_linked", "このメールアドレスは別の方法"],
  ["state_mismatch", "Shields"],
  ["unable_to_get_user_info", "ログインを完了できません"],
  ["other", "キャンセルした場合"],
])("認証エラー %s の案内と復帰先を保持", async (code, text) => {
  sessionStorage.setItem(registrationReturnKey, JSON.stringify(saved()));
  render("?error=" + code);
  await waitFor(text);
  expect(JSON.parse(sessionStorage.getItem(registrationReturnKey)!)).toMatchObject({
    oauthStarted: false,
    entry: { roomCode: "23456" },
  });
});
test("X での失敗は直前に X を選んだ場合だけ案内する", async () => {
  sessionStorage.setItem("tetraboard:x-sign-in", String(Date.now()));
  render("?error=unable_to_get_user_info");
  await waitFor("Xから本人の情報");
  expect(sessionStorage.getItem("tetraboard:x-sign-in")).toBeNull();
});
test("管理画面の再認証は Google だけを出し計測値を送らない", async () => {
  session.current = { status: "signed-in", user };
  render("?destination=admin&reauth=google");
  await waitFor("管理画面へログイン");
  expect(target.textContent).not.toContain("Discordで続ける");
  expect(target.textContent).not.toContain("バッジ");
  click("Googleで続ける");
  await waitFor("開始できません");
  expect(requests).toEqual([{ provider: "google", destination: "admin" }]);
});
test.each([
  ["", "/account"],
  ["?destination=admin", "/admin"],
])("設定済みならページを読み直す %s", async (search, path) => {
  const replace = spyOn(window.location, "replace").mockImplementation(() => {});
  session.current = { status: "signed-in", user };
  render(search);
  for (let i = 0; i < 50 && !replace.mock.calls.length; i++) await Bun.sleep(5);
  expect(replace).toHaveBeenCalledWith(path);
  expect(replace).toHaveBeenCalledTimes(1);
  expect(target.querySelector("h1")).toBeNull();
});
test("セッション確認の失敗から再試行する", async () => {
  session.current = { status: "loading" };
  render();
  await waitFor("ログイン状態を確認しています");
  session.current = { status: "error" };
  await waitFor("再試行");
  click("再試行");
  await waitFor("登録・ログイン");
});
function handoff() {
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
  registration = {
    ...flow,
    playerId: crypto.randomUUID(),
    holdUntilMs: Date.now() + 60000,
    claimUntilMs: Date.now() + 3600000,
    identity: "unverified",
    seat: "held",
    record: "unclaimed",
  };
  sessionStorage.setItem(guestRegistrationKey, JSON.stringify(flow));
  return flow;
}
test("終局後のゲスト連携は資格を検証して再ログインを案内する", async () => {
  handoff();
  render();
  await waitFor("席をあと");
  expect(target.textContent).toContain("ゲストアカウントを連携する");
  expect(target.textContent).toContain("Googleで続ける");
});

test("引き継ぎ完了時に参加資格と結果を React のルームへ渡す", async () => {
  const flow = handoff();
  registration = { ...registration, identity: "ready", seat: "complete", record: "complete" };
  const replace = spyOn(window.history, "replaceState").mockImplementation(() => {});
  const reload = spyOn(window.location, "reload").mockImplementation(() => {});
  session.current = { status: "signed-in", user };
  render();
  for (let i = 0; i < 60 && !reload.mock.calls.length; i++) await Bun.sleep(5);
  expect(replace).toHaveBeenCalledWith(
    {
      usr: { registrationResult: { matchId: flow.matchId, record: "complete", linkedGuest: true } },
    },
    "",
    "/rooms/12345?invite=" + flow.instanceId,
  );
  expect(reload).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem("tetraboard:room:12345:membership")).toBe(flow.newToken);
});
test("OAuth の開始が失敗しても入室下書きを取り消さず、開始前の状態に戻す", async () => {
  sessionStorage.setItem(registrationReturnKey, JSON.stringify(saved()));
  render();
  await waitFor("Googleで続ける");
  click("Googleで続ける");
  await waitFor("開始できません");
  expect(requests[0]).toMatchObject({ provider: "google", analytics: { entry: "login-page" } });
  expect(JSON.parse(sessionStorage.getItem(registrationReturnKey)!)).toMatchObject({
    oauthStarted: false,
    entry: saved().entry,
  });
});

test("認証失敗後の明示的な戻りに掲示板の下書きと元の閲覧者を渡す", async () => {
  const destination = {
    path: "/posts",
    createdAt: Date.now(),
    oauthStarted: true,
    boardDraft: { kind: "post", game: "shogi", text: "連携前の投稿" },
  };
  sessionStorage.setItem(registrationReturnKey, JSON.stringify(destination));
  render("?error=state_mismatch");
  await waitFor("元の画面へ戻る");
  click("元の画面へ戻る");
  await Promise.resolve();
  expect(goto).toHaveBeenCalledWith("/posts", {
    replace: true,
    persistState: true,
    state: { registrationReturn: destination, boardReturnViewer: "signed-out" },
  });
  expect(sessionStorage.getItem(registrationReturnKey)).toBeNull();
});

test("認証中に閲覧者が変わると復帰先に本文と棋譜を渡さない", async () => {
  session.current = { status: "signed-in", user: { ...user, isGuest: true, profileId: "other" } };
  sessionStorage.setItem(
    registrationReturnKey,
    JSON.stringify({
      path: "/games/shogi/posts?match=12345678-1234-4234-8234-123456789012&position=37",
      createdAt: Date.now(),
      oauthStarted: true,
      boardDraftViewer: "signed-out",
      boardDraft: { kind: "post", text: "前の人の投稿" },
    }),
  );
  render("?error=state_mismatch");
  await waitFor("元の画面へ戻る");
  click("元の画面へ戻る");
  await Promise.resolve();
  expect(goto).toHaveBeenCalledWith("/games/shogi/posts", {
    replace: true,
    persistState: true,
    state: {},
  });
});
