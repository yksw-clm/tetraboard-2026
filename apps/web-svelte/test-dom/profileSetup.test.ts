/// <reference types="@sveltejs/kit" />
import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { flushSync, mount, unmount } from "svelte";
import { legalAcknowledgement, legalVersion } from "@tetraboard/protocol/legal-consent";
import { avatarPresets, gameIds } from "@tetraboard/protocol";
import { guestRegistrationKey } from "../src/lib/client/guestRegistration.ts";
import { loadSession, session } from "../src/lib/client/session.svelte.ts";
import { mockKit } from "./kit.ts";

const page = {
  data: { passThroughRouteIds: [] },
  url: new URL("https://tetraboard.net/account/setup"),
};
const goto = mock(async () => {});
mockKit(page, { goto });
const { default: Setup } = await import("../src/routes/account/setup/+page.svelte");
const target = document.createElement("div");
const user = { name: "太郎", username: "taro", profileCompleted: false, avatarUrl: null };
const original = globalThis.fetch;
let component: ReturnType<typeof mount>;
let requests: RequestInit[];
let registration: Record<string, unknown>;
let failure: string | undefined;
let readSession: () => Response;

beforeEach(() => {
  readSession = () => Response.json({ user });
  requests = [];
  failure = undefined;
  goto.mockClear();
  sessionStorage.clear();
  session.current = { status: "signed-in", user };
  document.body.append(target);
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith("/api/registrations/")) return Response.json(registration);
    if (String(input) === "/api/account/setup" && init) {
      requests.push(init);
      if (failure) return Response.json({ message: failure }, { status: 409 });
      return Response.json({ ...user, profileCompleted: true });
    }
    if (String(input) === "/api/account/session") return readSession();
    throw new Error(String(input));
  }, original);
});
afterEach(async () => {
  await unmount(component);
  target.remove();
  sessionStorage.clear();
  globalThis.fetch = original;
  mock.restore();
});
function render(search = "") {
  page.url.search = search;
  component = mount(Setup, { target });
  flushSync();
}
async function waitFor(check: () => boolean) {
  for (let i = 0; i < 80 && !check(); i++) await Bun.sleep(5);
  expect(check()).toBe(true);
}
const form = () => !!target.querySelector("form");
function input(name: string, value: string) {
  const field = target.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
}
function submit() {
  target.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
  flushSync();
}
function handoff(linkGuest = true) {
  const flow = {
    registrationId: crypto.randomUUID(),
    secret: "a".repeat(64),
    instanceId: crypto.randomUUID(),
    matchId: crypto.randomUUID(),
    roomId: "12345",
    game: "shogi",
    newToken: "b".repeat(64),
    createdAtMs: Date.now(),
    ...(linkGuest ? { linkGuest: true } : {}),
  };
  registration = {
    ...flow,
    playerId: crypto.randomUUID(),
    holdUntilMs: Date.now() + 60000,
    claimUntilMs: Date.now() + 3600000,
    identity: "profile_required",
    seat: "held",
    record: "unclaimed",
  };
  sessionStorage.setItem(guestRegistrationKey, JSON.stringify(flow));
  return flow;
}
function navigation() {
  const replace = spyOn(window.history, "replaceState").mockImplementation(() => {});
  const reload = spyOn(window.location, "reload").mockImplementation(() => {});
  return async () => {
    await waitFor(() => reload.mock.calls.length > 0);
    expect(replace).toHaveBeenCalledWith({ usr: {} }, "", "/account");
    expect(reload).toHaveBeenCalledTimes(1);
  };
}
test("未ログインは履歴を置き換えてログインへ移る", async () => {
  session.current = { status: "signed-out" };
  render();
  await waitFor(() => goto.mock.calls.length > 0);
  expect(goto).toHaveBeenCalledWith("/login", { replace: true, state: { sessionLost: false } });
});
test("入力中にログインが切れたことをログイン画面に渡す", async () => {
  render();
  await waitFor(form);
  session.current = { status: "signed-out" };
  flushSync();
  expect(goto).toHaveBeenCalledWith("/login", { replace: true, state: { sessionLost: true } });
});
test("設定済みなら React のマイページを読み直す", async () => {
  const moved = navigation();
  session.current = { status: "signed-in", user: { ...user, profileCompleted: true } };
  render();
  await moved();
  expect(form()).toBe(false);
});
test("確認中と失敗時は状態を示し、再試行後に初回設定を表示する", async () => {
  session.current = { status: "loading" };
  render();
  expect(target.textContent).toContain("ログイン状態を確認しています…");
  session.current = { status: "error" };
  await waitFor(() => !!target.querySelector('[role="alert"]'));
  target.querySelector<HTMLButtonElement>("button")!.click();
  await waitFor(form);
  expect(target.querySelector("h1")?.textContent).toBe("プロフィールを作成");
  expect(target.textContent).toContain(legalAcknowledgement);
  expect(
    target.querySelectorAll('form nav a[target="_blank"][rel="noopener noreferrer"]').length,
  ).toBeGreaterThan(0);
});
test("引き継ぎの初回設定で資格と入力、同意の版を送信し、保存後にマイページへ移る", async () => {
  const moved = navigation();
  const flow = handoff();
  render();
  await waitFor(form);
  expect(target.textContent).toContain("ゲストアカウントを連携する");
  expect(target.textContent).not.toContain("プロフィールを作成する");
  input("name", " 花子 ");
  input("username", "@Hanako");
  input("profileMessage", " よろしく ");
  target.querySelector<HTMLButtonElement>('[aria-label="にこにこ将棋駒"]')!.click();
  target.querySelector<HTMLButtonElement>('[role="group"] button')!.click();
  flushSync();
  submit();
  expect(target.querySelector('button[type="submit"]')?.getAttribute("aria-busy")).toBe("true");
  await moved();
  expect(requests).toHaveLength(1);
  const request = requests[0]!;
  expect(request.method).toBe("POST");
  expect(request.credentials).toBe("same-origin");
  expect(request.cache).toBe("no-store");
  expect(request.headers).toEqual({
    "X-Registration-Id": flow.registrationId,
    "X-Registration-Secret": flow.secret,
  });
  expect(Object.fromEntries(request.body as FormData)).toEqual({
    name: " 花子 ",
    username: "@Hanako",
    consentVersion: legalVersion,
    avatarAction: "preset",
    avatarPresetId: avatarPresets[0].id,
    profileMessage: "よろしく",
    favoriteGames: JSON.stringify([gameIds[0]]),
  });
});
test("guestMerge 中は linkGuest の引き継ぎ画面を出さない", async () => {
  handoff();
  render("?guestMerge=1");
  await waitFor(form);
  expect(target.textContent).not.toContain("ゲストアカウントを連携する");
});
test("guestMerge 中も通常の引き継ぎは表示する", async () => {
  handoff(false);
  render("?guestMerge=1");
  await waitFor(form);
  expect(target.textContent).toContain("この対局をアカウントに引き継ぐ");
});
test("ID が空のまま送信すると ID 欄のエラーを表示する", async () => {
  render();
  await waitFor(form);
  input("username", "");
  submit();
  const error = target.querySelector('[data-slot="field-error"]');
  expect(error?.textContent).toBe("IDは英数字・_の3〜20文字で入力してください。");
  expect(error?.getAttribute("data-visible")).toBe("true");
  expect(requests).toHaveLength(0);
});
test("名前、ID、ひとことの検証失敗時は保存しない", async () => {
  render();
  await waitFor(form);
  input("name", "   ");
  input("username", "a!");
  input("profileMessage", "あ".repeat(31));
  submit();
  expect(target.textContent).toContain("名前は1〜10文字で入力してください。");
  expect(target.textContent).toContain("IDは英数字・_の3〜20文字で入力してください。");
  expect(target.textContent).toContain("ひとことは改行なしの30文字以内で入力してください。");
  expect(requests).toHaveLength(0);
});
test("保存 API のエラーを表示し入力を残す", async () => {
  failure = "このIDはすでに使われています。";
  render();
  await waitFor(form);
  submit();
  await waitFor(() => !!target.querySelector('[role="alert"]'));
  expect(target.textContent).toContain(failure);
  expect(requests[0]?.headers).toBeUndefined();
  expect((requests[0]!.body as FormData).get("avatarAction")).toBe("keep");
  expect(target.querySelector<HTMLInputElement>('[name="username"]')?.value).toBe("taro");
});
async function chooseImage(blob: Blob) {
  render();
  await waitFor(form);
  const previous = globalThis.createImageBitmap;
  const close = mock(() => {});
  globalThis.createImageBitmap = mock(
    async () => ({ width: 500, height: 300, close }) as ImageBitmap,
  );
  const canvas = document.createElement("canvas");
  const drawImage = mock(() => {});
  spyOn(canvas, "getContext").mockReturnValue({
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  spyOn(canvas, "toBlob").mockImplementation((callback) => callback(blob));
  const create = document.createElement.bind(document);
  spyOn(document, "createElement").mockImplementation((tag: string) =>
    tag === "canvas" ? canvas : create(tag),
  );
  try {
    const file = target.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(file, "files", {
      value: [new File(["x"], "a.png", { type: "image/png" })],
    });
    file.dispatchEvent(new Event("change", { bubbles: true }));
    flushSync();
    expect(target.textContent).toContain("画像を読み込んでいます…");
    await waitFor(() => !file.disabled);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 100, 0, 300, 300, 0, 0, 256, 256);
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    globalThis.createImageBitmap = previous;
  }
}
test("WebP 変換に失敗したらエラーを表示して入力を再開する", async () => {
  await chooseImage(new Blob([], { type: "image/webp" }));
  expect(target.textContent).toContain("画像の変換に失敗しました。別の画像をお試しください。");
});
test("中央を正方形に切り抜いた WebP を avatar.webp として送る", async () => {
  const moved = navigation();
  await chooseImage(new Blob(["image"], { type: "image/webp" }));
  expect(target.textContent).toContain("アップロード画像を削除");
  submit();
  await moved();
  const data = requests[0]!.body as FormData;
  expect(data.get("avatarAction")).toBe("replace");
  const file = data.get("avatar") as File;
  expect(file.name).toBe("avatar.webp");
  expect(file.type).toBe("image/webp");
  expect(await file.text()).toBe("image");
});

test("復帰時の本人確認が失敗しても再試行で入力を失わない", async () => {
  render();
  await waitFor(form);
  input("name", "花子");
  await loadSession(
    Object.assign(async () => new Response(null, { status: 500 }), original),
    true,
  );
  flushSync();
  expect(target.textContent).toContain("ログイン状態を確認できません");
  target.querySelector<HTMLButtonElement>("button")!.click();
  await waitFor(() => !target.querySelector('[role="alert"]'));
  expect(target.querySelector<HTMLInputElement>('[name="name"]')?.value).toBe("花子");
});

test("殻にない本人の詳細を初回設定で読み直し、取得失敗後も再試行できる", async () => {
  readSession = () => new Response(null, { status: 503 });
  render();
  await waitFor(() => !!target.querySelector('[role="alert"]'));
  expect(form()).toBe(false);
  readSession = () =>
    Response.json({
      user: {
        ...user,
        profileMessage: "こんにちは",
        favoriteGames: [gameIds[0]],
        avatarPresetId: avatarPresets[0].id,
        avatarUrl: "/api/avatars/custom",
      },
    });
  target.querySelector<HTMLButtonElement>("button")!.click();
  await waitFor(form);
  expect(target.querySelector<HTMLInputElement>('[name="profileMessage"]')?.value).toBe(
    "こんにちは",
  );
  expect(target.querySelector('[role="group"] button')?.getAttribute("aria-pressed")).toBe("true");
  const remove = [...target.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "アップロード画像を削除",
  );
  remove!.click();
  flushSync();
  expect(target.querySelector('[aria-label="にこにこ将棋駒"]')?.getAttribute("aria-pressed")).toBe(
    "true",
  );
  expect(session.current).toEqual({ status: "signed-in", user });
});
test("再確認で別の本人に切り替わったら元の入力を引き継がない", async () => {
  render();
  await waitFor(form);
  input("name", "入力中");
  readSession = () => Response.json({ user: { ...user, name: "次郎", username: "jiro" } });
  await loadSession(fetch, true);
  await waitFor(() => target.querySelector<HTMLInputElement>('[name="name"]')?.value === "次郎");
  expect(target.querySelector<HTMLInputElement>('[name="username"]')?.value).toBe("jiro");
});
