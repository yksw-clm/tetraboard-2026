/// <reference types="@sveltejs/kit" />
import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { loadSession, session } from "../src/lib/client/session.svelte.ts";
import { guestRegistrationKey } from "../src/lib/client/guestRegistration.ts";
import { registrationReturnKey } from "../src/lib/client/registrationReturn.ts";
import { mockKit } from "./kit.ts";
import { reactiveProps } from "./testProps.svelte.ts";

const setup = "/account/setup?linkAttempt=a&guestMerge=1&keep=2&linkResult=ok";
const origin = "https://tetraboard.net";
const data = { origin, indexable: false, passThroughRouteIds: [] as string[] };
const page = reactiveProps({
  url: new URL(setup, origin),
  route: { id: "/account/setup" },
  data,
  state: {},
  status: 200,
});
const goto = mock(async () => {});
mockKit(page, { goto });
const { default: Layout } = await import("../src/routes/+layout.svelte");
const target = document.createElement("div");
const original = globalThis.fetch;
const locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, "location");
const user = {
  profileId: crypto.randomUUID(),
  username: "taro",
  name: "太郎",
  profileCompleted: false,
  avatarUrl: null,
  isGuest: false,
};
const pending = { guestName: "ゲスト名" };
let component: ReturnType<typeof mount>;
let requests: string[];
let respond: (method: string) => Response | Promise<Response>;
let account: typeof user | null;

beforeEach(() => {
  sessionStorage.clear();
  session.current = { status: "loading" };
  goto.mockClear();
  requests = [];
  account = user;
  respond = () => Response.json({ pending });
  Object.defineProperty(globalThis, "location", { configurable: true, value: page.url });
  document.body.append(target);
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === "/api/account/session") return Response.json({ user: account });
    if (String(input) === "/api/account/guest-merge") {
      const method = init?.method ?? "GET";
      requests.push(method);
      return respond(method);
    }
    return Response.json({});
  }, original);
});
afterEach(async () => {
  if (component) await unmount(component);
  target.remove();
  globalThis.fetch = original;
  if (locationDescriptor) Object.defineProperty(globalThis, "location", locationDescriptor);
  else Reflect.deleteProperty(globalThis, "location");
  sessionStorage.clear();
  mock.restore();
});
function render(path = setup) {
  page.url = new URL(path, origin);
  component = mount(Layout, {
    target,
    props: {
      data,
      params: {},
      children: createRawSnippet(() => ({ render: () => "<div></div>" })),
    },
  });
  flushSync();
}
async function waitFor(check: () => boolean) {
  for (let i = 0; i < 80 && !check(); i++) await Bun.sleep(5);
  expect(check()).toBe(true);
}
const dialog = () => target.querySelector<HTMLDialogElement>("dialog[open]");
function click(label: string) {
  const button = [...target.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label,
  );
  expect(button).toBeDefined();
  button!.click();
  flushSync();
}
test("保留中のゲスト記録を本人に確認し、引き継ぐと履歴を置き換えて読み直す", async () => {
  const replace = spyOn(window.location, "replace").mockImplementation(() => {});
  render();
  await waitFor(() => !!dialog());
  expect(dialog()?.textContent).toContain("ゲストの記録を引き継ぐ");
  expect(dialog()?.textContent).toContain("ゲスト「ゲスト名」");
  expect(dialog()?.textContent).toContain("「太郎」へ引き継ぎますか？");
  expect(requests).toEqual(["GET"]);
  click("引き継ぐ");
  await waitFor(() => replace.mock.calls.length > 0);
  expect(requests).toEqual(["GET", "POST"]);
  expect(replace).toHaveBeenCalledWith("/account/setup?keep=2");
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
  sessionStorage.setItem(guestRegistrationKey, JSON.stringify(flow));
  return flow.registrationId;
}
function saveReturn(path: string) {
  sessionStorage.setItem(
    registrationReturnKey,
    JSON.stringify({ path, createdAt: Date.now(), oauthStarted: true }),
  );
}
test("既存アカウントへの引き継ぎを断ると関係するクエリだけを外す", async () => {
  render();
  await waitFor(() => !!dialog());
  click("引き継がずにログインする");
  await waitFor(() => !dialog());
  expect(requests).toEqual(["GET", "DELETE"]);
  expect(goto).toHaveBeenCalledWith("/account/setup?keep=2", { replace: true, state: undefined });
});
test("新規連携を閉じると同じ対局の登録と復帰先を消して読み直す", async () => {
  const replace = spyOn(window.location, "replace").mockImplementation(() => {});
  const roomRegistrationId = handoff();
  saveReturn("/games/shogi");
  respond = () => Response.json({ pending: { ...pending, isNewTarget: true, roomRegistrationId } });
  render();
  await waitFor(() => !!dialog());
  expect(dialog()?.textContent).toContain("名前と全記録を保って連携を完了");
  expect(dialog()?.textContent).toContain("連携をやめてログインする");
  dialog()!.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click();
  await waitFor(() => replace.mock.calls.length > 0);
  expect(requests).toEqual(["GET", "DELETE"]);
  expect(sessionStorage.getItem(guestRegistrationKey)).toBeNull();
  expect(sessionStorage.getItem(registrationReturnKey)).toBeNull();
  expect(replace).toHaveBeenCalledWith("/account/setup?keep=2");
});
test("Esc でサポーター連携を断ったときは復帰情報を消して履歴に渡す", async () => {
  const key = "tetraboard:supporter-setup-return";
  sessionStorage.setItem(key, JSON.stringify({ viewerRef: "a".repeat(22), startedAt: Date.now() }));
  saveReturn("/supporter");
  render("/account/setup?guestMerge=1");
  await waitFor(() => !!dialog());
  dialog()!.dispatchEvent(new Event("cancel", { cancelable: true }));
  await waitFor(() => !dialog());
  expect(requests).toEqual(["GET", "DELETE"]);
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(sessionStorage.getItem(registrationReturnKey)).toBeNull();
  expect(goto).toHaveBeenCalledWith("/account/setup", {
    replace: true,
    state: { supporterSetupDeclined: true },
  });
});
test("保留が解消済みなら対局の手続きを残したまま再開する", async () => {
  handoff();
  respond = () => Response.json({ pending: null });
  render();
  await waitFor(() => goto.mock.calls.length > 0);
  expect(goto).toHaveBeenCalledWith("/account/setup?keep=2", { replace: true });
  expect(sessionStorage.getItem(guestRegistrationKey)).not.toBeNull();
  expect(dialog()).toBeNull();
});
test("保留の取得失敗を表示し、再試行で確認に戻れる", async () => {
  respond = () => new Response(null, { status: 503 });
  render();
  await waitFor(() => !!target.querySelector('[role="alert"]'));
  expect(target.textContent).toContain(
    "ゲスト記録の引き継ぎ状態を確認できません。再試行してください。",
  );
  respond = () => Response.json({ pending });
  click("再試行");
  await waitFor(() => !!dialog());
  expect(requests).toEqual(["GET", "GET"]);
});
test("処理中の Esc と二重送信を防ぎ、応答エラー後は再度選べる", async () => {
  const response = Promise.withResolvers<Response>();
  respond = (method) => (method === "POST" ? response.promise : Response.json({ pending }));
  render();
  await waitFor(() => !!dialog());
  click("引き継ぐ");
  expect(dialog()!.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.disabled).toBe(true);
  const event = new Event("cancel", { cancelable: true });
  dialog()!.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  click("引き継ぐ");
  expect(requests).toEqual(["GET", "POST"]);
  response.resolve(Response.json({ message: "同じ大会に参加しています" }, { status: 409 }));
  await waitFor(() => !!dialog()?.querySelector('[role="alert"]'));
  expect(dialog()?.textContent).toContain("同じ大会に参加しています");
  click("引き継がずにログインする");
  await waitFor(() => !dialog());
  expect(requests).toEqual(["GET", "POST", "DELETE"]);
});
test("本人の確認を待ち、確認が失敗したら引き継ぎを送信しない", async () => {
  render();
  await waitFor(() => !!dialog());
  const response = Promise.withResolvers<Response>();
  const check = loadSession(
    Object.assign(() => response.promise, original),
    true,
  );
  click("引き継ぐ");
  expect(requests).toEqual(["GET"]);
  response.resolve(new Response(null, { status: 503 }));
  await check;
  await waitFor(() => dialog()?.getAttribute("aria-busy") === "false");
  expect(requests).toEqual(["GET"]);
});
test("本人が変わったら確認を取り直し、古い応答を無視する", async () => {
  const first = Promise.withResolvers<Response>();
  respond = () =>
    requests.length === 1
      ? first.promise
      : Response.json({ pending: { guestName: "新しいゲスト" } });
  render();
  await waitFor(() => requests.length === 1);
  account = { ...user, profileId: crypto.randomUUID(), name: "次郎" };
  await loadSession();
  await waitFor(() => !!dialog());
  first.resolve(Response.json({ pending }));
  await Bun.sleep(0);
  expect(requests).toEqual(["GET", "GET"]);
  expect(dialog()?.textContent).toContain("新しいゲスト");
  expect(dialog()?.textContent).toContain("「次郎」");
});
for (const [title, path, viewer] of [
  ["クエリなし", "/account/setup", user],
  ["無効なクエリ", "/account/setup?guestMerge=0", user],
  ["未ログイン", setup, null],
  ["ゲスト", setup, { ...user, isGuest: true }],
  ["練習中", "/games/shogi/practice?guestMerge=1", user],
] as const) {
  test(title + "では保留を取得しない", async () => {
    account = viewer;
    render(path);
    await waitFor(() => session.current.status !== "loading");
    await Bun.sleep(0);
    expect(requests).toEqual([]);
    expect(dialog()).toBeNull();
  });
}

test("確認を待つ間に本人が変わった場合は前の選択を送らない", async () => {
  render();
  await waitFor(() => !!dialog());
  const response = Promise.withResolvers<Response>();
  const check = loadSession(
    Object.assign(() => response.promise, original),
    true,
  );
  click("引き継ぐ");
  response.resolve(
    Response.json({ user: { ...user, profileId: crypto.randomUUID(), name: "次郎" } }),
  );
  await check;
  await waitFor(() => !!dialog()?.textContent?.includes("次郎"));
  expect(requests).toEqual(["GET", "GET"]);
});
test("別の対局の連携を断っても保存中の登録情報は消さない", async () => {
  handoff();
  saveReturn("/games/shogi");
  respond = () =>
    Response.json({ pending: { ...pending, roomRegistrationId: crypto.randomUUID() } });
  render();
  await waitFor(() => !!dialog());
  click("引き継がずにログインする");
  await waitFor(() => goto.mock.calls.length > 0);
  expect(requests).toEqual(["GET", "DELETE"]);
  expect(sessionStorage.getItem(guestRegistrationKey)).not.toBeNull();
  expect(sessionStorage.getItem(registrationReturnKey)).not.toBeNull();
});
