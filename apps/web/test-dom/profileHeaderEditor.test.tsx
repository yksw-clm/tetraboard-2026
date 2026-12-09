import {
  profileHeaderImageUrl,
  profileHeaderMetadataUrl,
  profileHeaderOperationIssuedAt,
} from "@tetraboard/protocol/profile-header";
import { afterEach, expect, mock, test } from "bun:test";
import { MemoryRouter, Route, Routes } from "react-router";
import { ProfilePage } from "../src/features/account/AccountPages";
import { AccountLayout } from "../src/features/account/AccountSession";
import { AccountContext, type SessionFocusRecheck } from "../src/features/account/useAccount";
import { profile } from "../test/fixtures/account";
import {
  focusAfterSessionInterval,
  act,
  clock,
  enter,
  flush,
  press,
  render,
  requests,
  rerender,
} from "./harness";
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
const imageUrl = profileHeaderImageUrl(first.profileId, version);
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
const headerFrame = () => {
  const firstChild = document.querySelector(
    '[data-testid="account-profile-card"]',
  )?.firstElementChild;
  return firstChild?.classList.contains("aspect-[4/1]") ? firstChild : null;
};
const headerMark = `tetraboard:profile-header:${first.profileId}`;
const settings = () =>
  [...(dialog()?.querySelectorAll("legend") ?? [])].find((legend) =>
    legend.textContent?.includes("ヘッダー画像"),
  );
const headerAction = (label: string) =>
  dialog().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const headerPicker = () =>
  dialog().querySelector<HTMLInputElement>('input[accept="image/jpeg,image/png,image/webp"]')!;
const headerDraftAction = (label: string) =>
  [...dialog().querySelectorAll("button")].find((button) => button.textContent?.trim() === label);
const headerSave = () => headerDraftAction("ヘッダー画像を保存");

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

async function selectFile(fileType = "image/png") {
  const input = headerPicker();
  const file = new File(["image"], "選択した画像", { type: fileType });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.focus();
    button.click();
  });
}

async function preloadEditor() {
  await import("../src/features/profileHeader/ProfileHeaderEditor");
  await import("../src/features/profileHeader/convertProfileHeader");
}

async function loadSavedHeader() {
  metadata()[0]!.respond({ imageUrl });
  await flush();
  images()[0]!.respond("saved", 200, { "Content-Type": "image/webp" });
  await flush();
}

const originalOnline = Object.getOwnPropertyDescriptor(navigator, "onLine");
afterEach(() => {
  act(() => window.dispatchEvent(new Event("pagehide")));
  if (originalOnline) Object.defineProperty(navigator, "onLine", originalOnline);
  else Reflect.deleteProperty(navigator, "onLine");
});

test("本人の印で最初から4:1の枠を取り、画像に置き換えて同じタブの再訪で使う", async () => {
  localStorage.setItem(headerMark, "1");
  const view = render(page());
  expect(headerImage()).toBeNull();
  const placeholder = headerFrame();
  expect(placeholder?.getAttribute("aria-hidden")).toBe("true");
  metadata()[0]!.respond({ imageUrl });
  await flush();
  expect(headerFrame()).toBe(placeholder);
  images()[0]!.respond("saved", 200, { "Content-Type": "image/webp" });
  await flush();
  const loaded = headerImage()!;
  expect(headerFrame()).toBe(loaded);
  expect([loaded.width, loaded.height]).toEqual([1200, 300]);
  localStorage.removeItem(headerMark);
  act(() => loaded.dispatchEvent(new Event("load")));
  expect(localStorage.getItem(headerMark)).toBe("1");

  rerender(view, <p>別の画面</p>);
  rerender(view, page());
  expect(headerImage()?.src).toBe(loaded.src);
  expect(metadata()).toHaveLength(2);
  expect(images()).toHaveLength(1);
});

test.each(["画像なし", "通信失敗", "画像の読み込み失敗", "15秒"])(
  "%sで本人の枠を外し、画像なしの確認で印も消す",
  async (result) => {
    localStorage.setItem(headerMark, "1");
    render(page());
    expect(headerFrame()).not.toBeNull();
    if (result === "画像なし") metadata()[0]!.respond({ imageUrl: null });
    if (result === "通信失敗") metadata()[0]!.reject();
    if (result === "画像の読み込み失敗") {
      await loadSavedHeader();
      act(() => headerImage()?.dispatchEvent(new Event("error")));
    }
    if (result === "15秒") {
      clock.advance(14_999);
      expect(headerFrame()).not.toBeNull();
      clock.advance(1);
      expect(metadata()[0]!.init.signal?.aborted).toBe(true);
    }
    await flush();
    expect(headerFrame()).toBeNull();
    expect(localStorage.getItem(headerMark)).toBe(result === "画像なし" ? null : "1");
  },
);

test("ゲストでは保存された印を読まず、別の本人のマイページにも枠を出さない", () => {
  localStorage.setItem(headerMark, "1");
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
  const getItem = mock(localStorage.getItem.bind(localStorage));
  Object.defineProperty(globalThis, "localStorage", { value: { getItem } });
  try {
    const view = render(page({ ...first, isGuest: true }, null));
    expect(headerFrame()).toBeNull();
    expect(getItem).not.toHaveBeenCalledWith(headerMark);
    rerender(view, page(other, otherRef));
    expect(headerFrame()).toBeNull();
    expect(getItem).not.toHaveBeenCalledWith(headerMark);
  } finally {
    Object.defineProperty(globalThis, "localStorage", original);
  }
});

test("localStorage を使えなくても画像を表示して再訪で使う", async () => {
  const deny = () => {
    throw new DOMException("Storage blocked", "SecurityError");
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
  const getItem = mock(deny);
  const setItem = mock(deny);
  Object.defineProperty(globalThis, "localStorage", { value: { getItem, setItem } });
  try {
    const view = render(page());
    expect(headerFrame()).toBeNull();
    await loadSavedHeader();
    const src = headerImage()?.src;
    expect(src).toStartWith("blob:");
    act(() => headerImage()?.dispatchEvent(new Event("load")));
    expect(getItem).toHaveBeenCalledWith(headerMark);
    expect(setItem).toHaveBeenCalledWith(headerMark, "1");
    rerender(view, <p>別の画面</p>);
    rerender(view, page());
    expect(headerImage()?.src).toBe(src);
  } finally {
    Object.defineProperty(globalThis, "localStorage", original);
  }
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
  await loadSavedHeader();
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
    await selectFile();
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
  focusAfterSessionInterval();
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

async function confirmCameraSession(user = first, ref = viewerRef) {
  confirmAccount(user, ref);
  await flush();
}

async function openCamera() {
  setOnline(true);
  await preloadEditor();
  const view = render(
    <MemoryRouter initialEntries={["/account"]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/account" element={<ProfilePage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  await confirmCameraSession();
  press(view, "プロフィールを編集");
  await flush();
  ownerRequests()[0]!.respond({ version: null, hasImage: false, canReplace: true, viewerRef });
  await flush();
  const camera = headerAction("ヘッダー画像を選ぶ")!;
  const picker = headerPicker();
  let pickerOpened = false;
  picker.addEventListener("click", () => (pickerOpened = true), { once: true });
  await click(camera);
  expect(pickerOpened).toBe(true);
  return { view, camera, picker };
}

function returnFromPicker() {
  focusAfterSessionInterval();
  expect(sessions()).toHaveLength(2);
  expect(headerAction("ヘッダー画像を選ぶ")?.disabled).toBe(true);
  act(() => dialog().focus());
}

test("未設定から中央切り抜きをプレビューし、取消と保存失敗後の再送を独立して操作できる", async () => {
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
  const camera = headerAction("ヘッダー画像を選ぶ")!;
  expect(camera).not.toBeNull();
  expect(dialog().textContent).toContain("Premium");
  expect(dialog().textContent).toContain("JPEG・PNG・WebP（5 MiB以下）");
  expect(dialog().textContent).not.toContain("資格が戻ると自動で再公開");
  expect(headerPreview()).toBeNull();
  expect(headerAction("ヘッダー画像を削除")).toBeNull();
  expect(headerSave()).toBeUndefined();
  let pickerOpened = 0;
  headerPicker().addEventListener("click", () => pickerOpened++);
  await click(camera);
  expect(pickerOpened).toBe(1);
  const name = dialog().querySelector<HTMLInputElement>('input[name="name"]')!;
  const avatar = dialog().querySelector<HTMLButtonElement>(
    'button[aria-label="好奇心いっぱいの緑石"]',
  )!;
  enter(name, "まだ保存していない名前");
  act(() => avatar.click());
  expect(avatar.getAttribute("aria-pressed")).toBe("true");

  await selectFile("image/gif");
  expect(dialog().querySelector('[role="alert"]')?.textContent).toContain("5 MiB");
  const resumeConversion = holdImage();
  setImage(2400, 1200);
  await click(camera);
  await selectFile();
  await resumeConversion.started;
  expect(camera.disabled).toBe(true);
  expect(dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')?.disabled).toBe(true);
  expect(dialog().querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  act(() => dialog().focus());
  expect(document.activeElement === dialog()).toBe(true);
  resumeConversion();
  await flush();
  expect(draws.at(-1)).toEqual([image, 0, 300, 2400, 600, 0, 0, 1200, 300]);
  expect(headerPreview()?.getAttribute("src")).toStartWith("blob:");
  expect(headerAction("別の画像を選ぶ")).toBe(camera);
  expect(document.activeElement === camera).toBe(true);
  await click(headerAction("プレビュー画像を取り消す")!);
  expect(headerPreview()).toBeNull();
  expect(headerSave()).toBeUndefined();
  expect(document.activeElement).toBe(camera);
  await selectFile();
  expect(headerPreview()?.getAttribute("src")).toStartWith("blob:");
  await click(headerDraftAction("画像の変更を取り消す")!);
  expect(headerPreview()).toBeNull();
  expect(headerSave()).toBeUndefined();
  expect(document.activeElement).toBe(camera);
  await selectFile();
  expect(operations()).toHaveLength(0);

  await click(headerSave()!);
  expect(camera.disabled).toBe(true);
  expect(headerAction("プレビュー画像を取り消す")?.disabled).toBe(true);
  expect(dialog().querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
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
  const retry = headerSave()!;
  expect(document.activeElement).toBe(retry);
  await click(retry);
  const retryData = operations()[1]!.init.body as FormData;
  expect(retryData.get("operation")).toBe(firstData.get("operation"));
  operations()[1]!.respond({ version, hasImage: true, canReplace: true, viewerRef });
  await flush();
  expect(name.value).toBe("まだ保存していない名前");
  expect(avatar.getAttribute("aria-pressed")).toBe("true");
  expect(dialog().textContent).toContain("ヘッダー画像を保存しました");
  expect(document.activeElement).toBe(camera);
  expect(requests.some(({ init }) => init.method === "PATCH")).toBe(false);
});

test("保存済み画像の差し替えを取り消し、削除予定の取消・再選択・保存ができる", async () => {
  await preloadEditor();
  const view = render(page());
  await loadSavedHeader();
  press(view, "プロフィールを編集");
  await flush();
  ownerRequests()[0]!.respond({ version, hasImage: true, canReplace: true, viewerRef });
  await flush();
  const savedImage = headerPreview()?.src;
  expect(savedImage).toStartWith("blob:");
  const camera = headerAction("別の画像を選ぶ")!;
  const removeImage = () => headerAction("ヘッダー画像を削除");
  expect(camera).not.toBeNull();
  expect(removeImage()).not.toBeNull();
  const requestCount = requests.length;

  const conversion = holdImage();
  await click(camera);
  await selectFile();
  await conversion.started;
  expect(removeImage()?.disabled).toBe(true);
  expect(headerPreview()?.src).toBe(savedImage);
  const settings = camera.closest("fieldset")!;
  act(() => settings.focus());
  expect(document.activeElement === settings).toBe(true);
  conversion();
  await flush();
  expect(headerPreview()?.src).toStartWith("blob:");
  expect(headerPreview()?.src).not.toBe(savedImage);
  expect(document.activeElement === settings).toBe(true);
  await click(headerDraftAction("画像の変更を取り消す")!);
  expect(headerPreview()?.src).toBe(savedImage);
  expect(document.activeElement).toBe(camera);

  await click(removeImage()!);
  expect(headerPreview()).toBeNull();
  expect(removeImage()).toBeNull();
  expect(dialog().textContent).toContain("保存するとヘッダー画像を削除します。");
  expect(document.activeElement?.textContent).toBe("画像の変更を取り消す");
  expect(requests).toHaveLength(requestCount);
  await click(headerDraftAction("画像の変更を取り消す")!);
  expect(headerPreview()?.src).toBe(savedImage);
  expect(document.activeElement).toBe(camera);

  await click(removeImage()!);
  await click(camera);
  await selectFile();
  expect(headerPreview()?.src).toStartWith("blob:");
  expect(headerPreview()?.src).not.toBe(savedImage);
  expect(dialog().textContent).not.toContain("保存するとヘッダー画像を削除します。");
  await click(removeImage()!);
  expect(requests).toHaveLength(requestCount);
  await click(headerSave()!);
  const remove = operations()[0]!.init.body as FormData;
  expect(remove.has("image")).toBe(false);
  expect(JSON.parse(String(remove.get("operation")))).toMatchObject({ action: "remove", version });
  operations()[0]!.respond({
    version: other.profileId,
    hasImage: false,
    canReplace: true,
    viewerRef,
  });
  await flush();
  expect(headerPreview()).toBeNull();
  expect(headerAction("ヘッダー画像を選ぶ")).toBe(camera);
  expect(document.activeElement).toBe(camera);
  expect(dialog().textContent).toContain("ヘッダー画像を削除しました");
});

test("資格のない保存済み画像は削除だけでき、取消と保存後にもフォーカスを維持する", async () => {
  await preloadEditor();
  const view = render(page());
  await loadSavedHeader();
  expect(view.querySelector('img[alt="プロフィールのヘッダー画像"]')).not.toBeNull();
  press(view, "プロフィールを編集");
  await flush();
  ownerRequests()[0]!.respond({ version, hasImage: true, canReplace: false, viewerRef });
  await flush();
  expect(dialog().textContent).toContain("保存済みの画像は非公開です。");
  expect(headerPreview()).toBeNull();
  expect(headerAction("ヘッダー画像を選ぶ")).toBeNull();
  expect(headerAction("別の画像を選ぶ")).toBeNull();
  const remove = headerAction("ヘッダー画像を削除")!;
  expect(remove).not.toBeNull();
  const frame = remove.parentElement?.parentElement;
  await click(remove);
  expect(frame?.isConnected).toBe(false);
  await click(headerDraftAction("画像の変更を取り消す")!);
  expect(document.activeElement).toBe(headerAction("ヘッダー画像を削除"));
  await click(headerAction("ヘッダー画像を削除")!);
  expect(operations()).toHaveLength(0);
  await click(headerSave()!);
  operations()[0]!.respond({
    version: other.profileId,
    hasImage: false,
    canReplace: false,
    viewerRef,
  });
  await flush();
  expect(headerAction("ヘッダー画像を削除")).toBeNull();
  expect(headerSave()).toBeUndefined();
  expect(document.activeElement?.querySelector("legend")?.textContent).toContain("ヘッダー画像");
});

test("本人切替後に前の画像変換を反映せず、旧Workerでも編集本体が使える", async () => {
  const { view } = await openCamera();
  returnFromPicker();
  const completeConversion = holdImage();
  await selectFile();
  await completeConversion.started;

  await confirmCameraSession(other, otherRef);
  completeConversion();
  await flush();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  press(view, "プロフィールを編集");
  await flush();
  ownerRequests().at(-1)!.respond({}, 404);
  await flush();
  expect(headerPreview()).toBeNull();
  expect(settings()).toBeUndefined();
  const name = dialog().querySelector<HTMLInputElement>('input[name="name"]')!;
  enter(name, "新しい名前");
  press(dialog(), "保存");
  expect(requests.some(({ init }) => init.method === "PATCH")).toBe(true);
  expect(operations()).toHaveLength(0);
});

test.each(["画像変換", "本人と資格の再確認"])(
  "ファイル選択からの復帰で%sが先に終わっても、両方の完了後にカメラへ戻る",
  async (finishedFirst) => {
    const { camera, picker } = await openCamera();
    returnFromPicker();
    expect(headerAction("ヘッダー画像を選ぶ")).toBe(camera);
    expect(dialog().contains(picker)).toBe(true);

    const converted = holdImage();
    await selectFile();
    await converted.started;
    if (finishedFirst === "画像変換") {
      converted();
      await flush();
      expect(headerPreview()?.src).toStartWith("blob:");
      expect(headerSave()?.disabled).toBe(true);
    }
    await confirmCameraSession();
    expect(camera.disabled).toBe(true);
    expect(document.activeElement === dialog()).toBe(true);
    if (finishedFirst === "画像変換") {
      expect(headerSave()?.disabled).toBe(true);
      act(() => headerSave()!.click());
      expect(operations()).toHaveLength(0);
    }
    ownerRequests()[1]!.respond({ version: null, hasImage: false, canReplace: true, viewerRef });
    if (finishedFirst !== "画像変換") {
      await flush();
      expect(headerAction("ヘッダー画像を選ぶ")?.disabled).toBe(true);
      expect(document.activeElement === dialog()).toBe(true);
      converted();
    }
    await flush();
    expect(headerPreview()?.getAttribute("src")).toStartWith("blob:");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("別の画像を選ぶ");
    expect(operations()).toHaveLength(0);
    await click(headerSave()!);
    expect(operations()).toHaveLength(1);
    const body = operations()[0]!.init.body as FormData;
    expect(JSON.parse(String(body.get("operation")))).toMatchObject({
      action: "replace",
      viewerRef,
    });
  },
);

test("再確認中に別の入力へ移したフォーカスはカメラの再表示後も維持する", async () => {
  await openCamera();
  returnFromPicker();
  await selectFile();
  const name = dialog().querySelector<HTMLInputElement>('input[name="name"]')!;
  act(() => name.focus());
  expect(document.activeElement === name).toBe(true);
  await confirmCameraSession();
  ownerRequests()[1]!.respond({ version: null, hasImage: false, canReplace: true, viewerRef });
  await flush();
  expect(headerPreview()?.src).toStartWith("blob:");
  expect(document.activeElement === name).toBe(true);
  expect(operations()).toHaveLength(0);
});

test("ファイル選択をキャンセルした後の再確認では操作やフォーカスを復帰させない", async () => {
  const { picker } = await openCamera();
  returnFromPicker();
  act(() => picker.dispatchEvent(new Event("cancel", { bubbles: true })));
  // 本人の再確認中は、キャンセル済みの選択から変換を開始できません。
  const conversionCount = draws.length;
  await selectFile();
  expect(draws).toHaveLength(conversionCount);
  await confirmCameraSession();
  ownerRequests()[1]!.respond({ version: null, hasImage: false, canReplace: true, viewerRef });
  await flush();
  expect(headerAction("ヘッダー画像を選ぶ")?.disabled).toBe(false);
  expect(document.activeElement === dialog()).toBe(true);
  expect(headerPreview()).toBeNull();
  expect(headerSave()).toBeUndefined();
  expect(operations()).toHaveLength(0);
});

test("画像選択中に資格を失うとフォーカスを戻さず、後の資格確認でも復帰を持ち越さない", async () => {
  await openCamera();
  returnFromPicker();
  await selectFile();
  await confirmCameraSession();
  expect(document.activeElement === dialog()).toBe(true);
  ownerRequests()[1]!.respond({ version, hasImage: true, canReplace: false, viewerRef });
  await flush();
  expect(document.activeElement === dialog()).toBe(true);
  expect(headerAction("別の画像を選ぶ")).toBeNull();
  expect(headerPreview()).toBeNull();
  expect(headerSave()?.disabled).toBe(true);
  expect(operations()).toHaveLength(0);

  focusAfterSessionInterval();
  await confirmCameraSession();
  ownerRequests()[2]!.respond({ version, hasImage: true, canReplace: true, viewerRef });
  await flush();
  expect(headerAction("別の画像を選ぶ")?.disabled).toBe(false);
  expect(document.activeElement === dialog()).toBe(true);
  expect(operations()).toHaveLength(0);
});

test("画像選択から戻ってダイアログを閉じると、遅い再確認ではフォーカスや下書きを復帰させない", async () => {
  const { view } = await openCamera();
  returnFromPicker();
  await selectFile();
  await click(dialog().querySelector<HTMLButtonElement>('button[aria-label="閉じる"]')!);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await confirmCameraSession();
  press(view, "プロフィールを編集");
  await flush();
  const focusBeforeRead = document.activeElement;
  ownerRequests()[1]!.respond({ version: null, hasImage: false, canReplace: true, viewerRef });
  await flush();
  expect(document.activeElement === focusBeforeRead).toBe(true);
  expect(headerPreview()).toBeNull();
  expect(headerSave()).toBeUndefined();
  expect(operations()).toHaveLength(0);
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
  const remove = headerAction("ヘッダー画像を削除")!;
  expect(remove.disabled).toBe(true);
  await click(remove);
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
    await selectFile();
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
