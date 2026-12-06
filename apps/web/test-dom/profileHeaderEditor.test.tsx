import {
  profileHeaderMetadataUrl,
  profileHeaderOperationIssuedAt,
} from "@tetraboard/protocol/profile-header";
import { afterEach, expect, test } from "bun:test";
import { MemoryRouter, Route, Routes } from "react-router";
import { ProfilePage } from "../src/features/account/AccountPages";
import { AccountLayout } from "../src/features/account/AccountSession";
import { AccountContext, type SessionFocusRecheck } from "../src/features/account/useAccount";
import { profile } from "../test/fixtures/account";
import { act, clock, enter, flush, press, render, requests, rerender } from "./harness";
import { draws, holdImage, installImageBoundary, image, setImage } from "./imageBoundary";

installImageBoundary();

const ownerPath = "/api/account/supporter/profile-header";
const first = { ...profile, profileId: "10000000-0000-4000-8000-000000000001" };
const other = { ...profile, profileId: "20000000-0000-4000-8000-000000000002" };
const version = "30000000-0000-4000-8000-000000000003";
const viewerRef = "abcdefghijklmnopqrstuv";
const otherRef = "ABCDEFGHIJKLMNOPQRSTUV";
const supporterSession = { profileId: first.profileId, viewerRef };
const replacementSession = { profileId: first.profileId, viewerRef: otherRef };
const otherSession = { profileId: other.profileId, viewerRef: otherRef };
const metadataUrl = profileHeaderMetadataUrl(first.profileId);
const imageUrl = `${metadataUrl}/${version}`;
const metadata = () => requests.filter(({ url }) => url === metadataUrl);
const images = () => requests.filter(({ url }) => url === imageUrl);
const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
const ownerRequests = () =>
  requests.filter(({ url, init }) => url === ownerPath && init.method !== "POST");
const operations = () =>
  requests.filter(({ url, init }) => url === ownerPath && init.method === "POST");
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const headerPreview = () =>
  dialog()?.querySelector<HTMLImageElement>('img[alt="ヘッダー画像のプレビュー"]');
const headerImage = () =>
  document.querySelector<HTMLImageElement>('[alt="プロフィールのヘッダー画像"]');
const settings = () =>
  [...(dialog()?.querySelectorAll("legend") ?? [])].find(
    (legend) => legend.textContent === "ヘッダー画像",
  );
const headerSave = () =>
  [...dialog().querySelectorAll("button")].find(
    (button) => button.textContent === "ヘッダー画像を保存",
  );

function page(
  user = first,
  ref: string | null = viewerRef,
  recheck?: SessionFocusRecheck,
  error: string | null = null,
) {
  const confirmed =
    ref === viewerRef
      ? supporterSession
      : ref === otherRef
        ? user === first
          ? replacementSession
          : otherSession
        : undefined;
  return (
    <MemoryRouter initialEntries={["/account"]}>
      <AccountContext.Provider
        value={{
          user,
          sessionViewerRef: ref ?? undefined,
          supporterSession: confirmed,
          sessionFocusRecheck: recheck,
          loading: ref === null && !error,
          error,
          isConfirmedSession: (candidate) => ref !== null && candidate === user,
          refresh: async () => {},
          update: () => {},
        }}
      >
        <ProfilePage />
      </AccountContext.Provider>
    </MemoryRouter>
  );
}

function selectFile(fileType = "image/png") {
  const input = dialog().querySelector<HTMLInputElement>(
    'input[accept="image/jpeg,image/png,image/webp"]',
  )!;
  const file = new File(["image"], "選択した画像", { type: fileType });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
}

async function preloadEditor() {
  await import("../src/features/profileHeader/ProfileHeaderEditor");
  await import("../src/features/profileHeader/convertProfileHeader");
}

const originalOnline = Object.getOwnPropertyDescriptor(navigator, "onLine");
afterEach(() => {
  if (originalOnline) Object.defineProperty(navigator, "onLine", originalOnline);
  else Reflect.deleteProperty(navigator, "onLine");
});

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, value });
}

function windowEvent(type: string) {
  act(() => window.dispatchEvent(new Event(type)));
}

function confirmAccount(user = first, ref = viewerRef) {
  sessions().at(-1)!.respond({ user }, 200, { "X-Supporter-Viewer-Ref": ref });
}

async function openConnectedEditor(path = "/account") {
  setOnline(true);
  await preloadEditor();
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/account" element={<ProfilePage />} />
          <Route path="/login" element={<p>ログイン画面</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  confirmAccount();
  await flush();
  metadata()[0]!.respond({ imageUrl });
  await flush();
  images()[0]!.respond("saved", 200, { "Content-Type": "image/webp" });
  await flush();
  press(view, "プロフィールを編集");
  await flush();
  ownerRequests()[0]!.respond({ version, hasImage: true, canReplace: true, viewerRef });
  await flush();
  expect(headerPreview()?.src).toBe(headerImage()?.src);
  expect(headerPreview()?.src).toStartWith("blob:");
}

test.each(["online", "online→focus", "focus→online"])(
  "再接続（%s）は本人照合を1件にまとめ、本文と保存済みプレビューを新しく取得する",
  async (order) => {
    await openConnectedEditor(order === "online" ? "/ACCOUNT/" : "/account");
    const previous = headerImage()?.src;
    setOnline(false);
    windowEvent("offline");
    expect(headerImage()).toBeNull();
    expect(headerPreview()).toBeNull();
    expect(settings()).toBeUndefined();
    windowEvent("focus");
    expect(sessions()).toHaveLength(1);

    setOnline(true);
    for (const type of order.split("→")) {
      windowEvent(type);
      expect(headerImage()).toBeNull();
      expect(headerPreview()).toBeNull();
      expect(settings()).toBeUndefined();
      expect(sessions()).toHaveLength(2);
      expect(metadata()).toHaveLength(1);
      expect(ownerRequests()).toHaveLength(1);
      expect(images()).toHaveLength(1);
    }

    confirmAccount();
    await flush();
    expect(metadata()).toHaveLength(2);
    expect(ownerRequests()).toHaveLength(2);
    expect(headerImage()).toBeNull();
    expect(headerPreview()).toBeNull();
    metadata()[1]!.respond({ imageUrl });
    ownerRequests()[1]!.respond({ version, hasImage: true, canReplace: true, viewerRef });
    await flush();
    images()[1]!.respond("saved", 200, { "Content-Type": "image/webp" });
    await flush();
    expect(sessions()).toHaveLength(2);
    expect(headerImage()?.src).toStartWith("blob:");
    expect(headerImage()?.src).not.toBe(previous);
    expect(headerPreview()?.src).toBe(headerImage()?.src);
  },
);

test.each(["別本人", "同じプロフィールの別セッション", "失効", "通信失敗"])(
  "再接続後が%sなら以前の画像、未保存プレビュー、設定を表示しない",
  async (result) => {
    await openConnectedEditor();
    selectFile();
    await flush();
    const unsaved = headerPreview()?.src;
    expect(unsaved).toStartWith("blob:");
    expect(unsaved).not.toBe(headerImage()?.src);
    setOnline(false);
    windowEvent("offline");
    setOnline(true);
    windowEvent("online");
    expect(headerImage()).toBeNull();
    expect(headerPreview()).toBeNull();
    expect(settings()).toBeUndefined();

    if (result === "別本人") confirmAccount({ ...other, name: "別の合成本人" }, otherRef);
    if (result === "同じプロフィールの別セッション") confirmAccount(first, otherRef);
    if (result === "失効") sessions()[1]!.respond({ user: null });
    if (result === "通信失敗") sessions()[1]!.reject();
    await flush();

    expect(sessions()).toHaveLength(2);
    expect(headerImage()).toBeNull();
    expect(headerPreview() ?? null).toBeNull();
    expect(settings()).toBeUndefined();
    expect(images()).toHaveLength(1);
    expect(operations()).toHaveLength(0);
    if (result === "同じプロフィールの別セッション") {
      expect(metadata()).toHaveLength(2);
      expect(ownerRequests()).toHaveLength(2);
      ownerRequests()[1]!.respond({
        version,
        hasImage: true,
        canReplace: true,
        viewerRef: otherRef,
      });
      await flush();
      expect(settings()).toBeDefined();
      expect(headerPreview()).toBeNull();
      expect(headerSave()).toBeUndefined();
    } else {
      expect(metadata()).toHaveLength(1);
      expect(ownerRequests()).toHaveLength(1);
    }
    if (result === "別本人") expect(document.querySelector("h1")?.textContent).toBe("別の合成本人");
    if (result === "失効") expect(document.body.textContent).toContain("ログイン画面");
  },
);

test("接続断の前に始まったfocusと再切断前に始まった本人応答は再接続に採用しない", async () => {
  await openConnectedEditor();
  windowEvent("focus");
  const beforeDisconnect = sessions()[1]!;
  setOnline(false);
  windowEvent("offline");
  expect(beforeDisconnect.init.signal?.aborted).toBe(true);
  setOnline(true);
  windowEvent("online");
  const interrupted = sessions()[2]!;
  setOnline(false);
  windowEvent("offline");
  expect(interrupted.init.signal?.aborted).toBe(true);
  setOnline(true);
  windowEvent("online");
  expect(sessions()).toHaveLength(4);
  beforeDisconnect.respond({ user: first }, 200, { "X-Supporter-Viewer-Ref": viewerRef });
  interrupted.respond({ user: first }, 200, { "X-Supporter-Viewer-Ref": viewerRef });
  await flush();
  expect(headerImage()).toBeNull();
  expect(headerPreview()).toBeNull();
  expect(settings()).toBeUndefined();
  expect(metadata()).toHaveLength(1);
  expect(ownerRequests()).toHaveLength(1);
  sessions()[3]!.respond({ user: null });
  await flush();
  expect(document.body.textContent).toContain("ログイン画面");
  expect(images()).toHaveLength(1);
});

test("中央切り抜きをプレビューし、保存失敗後の再送と削除を他の下書きと独立して操作できる", async () => {
  await preloadEditor();
  const pageView = render(page());
  press(pageView, "プロフィールを編集");
  await flush();
  const serverDate = "Sat, 05 Dec 2026 09:00:00 GMT";
  ownerRequests()[0]!.respond(
    { version: null, hasImage: false, canReplace: true, viewerRef },
    200,
    { Date: serverDate },
  );
  await flush();
  expect(dialog().textContent).toContain("資格が戻ると自動で再公開");
  const name = dialog().querySelector<HTMLInputElement>('input[name="name"]')!;
  const avatar = dialog().querySelector<HTMLButtonElement>(
    'button[aria-label="好奇心いっぱいの緑石"]',
  )!;
  enter(name, "まだ保存していない名前");
  act(() => avatar.click());
  expect(avatar.getAttribute("aria-pressed")).toBe("true");

  selectFile("image/gif");
  expect(dialog().querySelector('[role="alert"]')?.textContent).toContain("5 MiB");
  const resumeConversion = holdImage();
  setImage(2400, 1200);
  selectFile();
  await resumeConversion.started;
  expect(dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')?.disabled).toBe(true);
  expect(dialog().querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  resumeConversion();
  await flush();
  expect(draws.at(-1)).toEqual([image, 0, 300, 2400, 600, 0, 0, 1200, 300]);
  expect(headerPreview()?.getAttribute("src")).toStartWith("blob:");
  press(dialog(), "画像の変更を取り消す");
  expect(headerPreview()).toBeNull();
  const resumeSecondConversion = holdImage();
  selectFile();
  await resumeSecondConversion.started;
  resumeSecondConversion();
  await flush();

  press(dialog(), "ヘッダー画像を保存");
  const firstData = operations()[0]!.init.body as FormData;
  expect(firstData.get("image")).toBeInstanceOf(Blob);
  expect(JSON.parse(String(firstData.get("operation")))).toMatchObject({
    action: "replace",
    version: null,
    viewerRef,
  });
  const { operationId } = JSON.parse(String(firstData.get("operation"))) as { operationId: string };
  expect(profileHeaderOperationIssuedAt(operationId)).toBe(Date.parse(serverDate));
  operations()[0]!.respond({}, 503);
  await flush();
  expect(headerPreview()).not.toBeNull();
  expect(dialog().textContent).toContain("ヘッダー画像を保存できませんでした");
  press(dialog(), "ヘッダー画像を保存");
  const retryData = operations()[1]!.init.body as FormData;
  expect(retryData.get("operation")).toBe(firstData.get("operation"));
  operations()[1]!.respond({ version, hasImage: true, canReplace: true, viewerRef });
  await flush();
  expect(name.value).toBe("まだ保存していない名前");
  expect(avatar.getAttribute("aria-pressed")).toBe("true");
  expect(dialog().textContent).toContain("ヘッダー画像を保存しました");
  expect(requests.some(({ init }) => init.method === "PATCH")).toBe(false);

  press(dialog(), "ヘッダー画像を削除");
  press(dialog(), "ヘッダー画像を保存");
  const remove = operations()[2]!.init.body as FormData;
  expect(remove.has("image")).toBe(false);
  expect(JSON.parse(String(remove.get("operation")))).toMatchObject({ action: "remove", version });
  operations()[2]!.respond({
    version: other.profileId,
    hasImage: false,
    canReplace: true,
    viewerRef,
  });
  await flush();
  expect(name.value).toBe("まだ保存していない名前");
  expect(avatar.getAttribute("aria-pressed")).toBe("true");
  expect(dialog().textContent).toContain("ヘッダー画像を削除しました");
});

test("本人切替後に前の画像変換を反映せず、旧Workerでも編集本体が使える", async () => {
  await preloadEditor();
  const view = render(page());
  press(view, "プロフィールを編集");
  await flush();
  ownerRequests()[0]!.respond({ version: null, hasImage: false, canReplace: true, viewerRef });
  await flush();
  const completeConversion = holdImage();
  selectFile();
  await completeConversion.started;

  rerender(view, page(other, otherRef));
  completeConversion();
  await flush();
  press(view, "プロフィールを編集");
  await flush();
  ownerRequests().at(-1)!.respond({}, 404);
  await flush();
  expect(headerPreview()).toBeNull();
  expect(dialog().querySelector("legend")?.textContent).not.toBe("ヘッダー画像");
  const name = dialog().querySelector<HTMLInputElement>('input[name="name"]')!;
  enter(name, "新しい名前");
  press(dialog(), "保存");
  expect(requests.some(({ init }) => init.method === "PATCH")).toBe(true);
  expect(operations()).toHaveLength(0);
});

test("ファイル選択から先にフォーカスが戻っても同じ本人の再確認をまたいでプレビューする", async () => {
  await preloadEditor();
  const view = render(page());
  press(view, "プロフィールを編集");
  await flush();
  ownerRequests()[0]!.respond({ version: null, hasImage: false, canReplace: true, viewerRef });
  await flush();
  const picker = dialog().querySelector<HTMLInputElement>(
    'input[accept="image/jpeg,image/png,image/webp"]',
  );
  expect(picker).not.toBeNull();
  press(dialog(), "ヘッダー画像を選ぶ");

  const recheck = { session: supporterSession, deadline: 10_000 };
  rerender(view, page(first, null, recheck));
  expect(dialog().contains(picker)).toBe(true);
  expect(dialog().textContent).not.toContain("ヘッダー画像を保存");
  const converted = holdImage();
  selectFile();
  await converted.started;
  converted();
  await flush();
  const draft = headerPreview()?.getAttribute("src");
  expect(draft).toStartWith("blob:");
  expect(headerSave()?.disabled).toBe(true);
  press(dialog(), "ヘッダー画像を保存");
  expect(operations()).toHaveLength(0);

  rerender(view, page(first, viewerRef, recheck));
  await flush();
  ownerRequests().at(-1)!.respond({ version: null, hasImage: false, canReplace: true, viewerRef });
  await flush();
  expect(headerPreview()?.getAttribute("src")).toBe(draft);
  press(dialog(), "ヘッダー画像を保存");
  expect(operations()).toHaveLength(1);
});

test("同じ本人のフォーカス再確認中は本文、保存済みプレビュー、設定を保持する", async () => {
  await preloadEditor();
  const view = render(page());
  metadata()[0]!.respond({ imageUrl });
  await flush();
  images()[0]!.respond("saved", 200, { "Content-Type": "image/webp" });
  await flush();
  press(view, "プロフィールを編集");
  await flush();
  ownerRequests()[0]!.respond({ version, hasImage: true, canReplace: true, viewerRef });
  await flush();
  const src = headerImage()?.src;
  const originalSettings = settings();
  expect(src).toStartWith("blob:");
  expect(headerPreview()?.src).toBe(src);
  expect(originalSettings).toBeDefined();

  const recheck = { session: supporterSession, deadline: 10_000 };
  rerender(view, page(first, null, recheck));
  expect(headerImage()?.src).toBe(src);
  expect(headerPreview()?.src).toBe(src);
  expect(settings()).toBe(originalSettings);
  press(dialog(), "ヘッダー画像を削除");
  expect(headerPreview()?.src).toBe(src);
  expect(ownerRequests()).toHaveLength(1);
  expect(metadata()).toHaveLength(1);

  rerender(view, page(first, viewerRef, recheck));
  expect(headerImage()?.src).toBe(src);
  expect(headerPreview()?.src).toBe(src);
  metadata()[1]!.respond({ imageUrl });
  await flush();
  expect(images()).toHaveLength(1);
  expect(ownerRequests()).toHaveLength(2);
});

test.each(["別セッション", "確認失敗", "期限切れ", "期限切れ直後の応答", "明示再確認"])(
  "%sでは本人のヘッダー設定と下書きを再表示しない",
  async (result) => {
    await preloadEditor();
    const view = render(page());
    press(view, "プロフィールを編集");
    await flush();
    ownerRequests()[0]!.respond({ version, hasImage: true, canReplace: true, viewerRef });
    await flush();
    selectFile();
    await flush();
    const draft = headerPreview()?.src;
    expect(draft).toStartWith("blob:");

    const recheck = { session: supporterSession, deadline: 10_000 };
    rerender(view, page(first, null, result === "明示再確認" ? undefined : recheck));
    if (result !== "明示再確認") expect(headerPreview()?.src).toBe(draft);
    if (result === "別セッション") rerender(view, page(first, otherRef));
    if (result === "確認失敗") rerender(view, page(first, null, undefined, "接続エラー"));
    if (result === "期限切れ") clock.advance(10_000);
    if (result === "期限切れ直後の応答") {
      // 非表示中にタイマーが抑制された状態で、本人確認応答だけが先に届きます。
      clock.now = 10_000;
      rerender(view, page(first, viewerRef, recheck));
    }
    expect(headerPreview()).toBeNull();
    expect(settings()).toBeUndefined();
    if (result !== "別セッション") rerender(view, page());
    ownerRequests()
      .at(-1)!
      .respond({
        version,
        hasImage: true,
        canReplace: true,
        viewerRef: result === "別セッション" ? otherRef : viewerRef,
      });
    await flush();
    expect(settings()).toBeDefined();
    expect(headerPreview()).toBeNull();
    expect(headerSave()).toBeUndefined();
  },
);
