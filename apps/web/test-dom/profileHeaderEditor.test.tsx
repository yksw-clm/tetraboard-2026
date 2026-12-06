import {
  profileHeaderImageUrl,
  profileHeaderMetadataUrl,
  profileHeaderOperationIssuedAt,
} from "@tetraboard/protocol/profile-header";
import { expect, test } from "bun:test";
import { MemoryRouter, Route, Routes } from "react-router";
import { ProfilePage } from "../src/features/account/AccountPages";
import { AccountLayout } from "../src/features/account/AccountSession";
import { AccountContext } from "../src/features/account/useAccount";
import { profile } from "../test/fixtures/account";
import { act, enter, flush, press, render, requests } from "./harness";
import { draws, holdImage, installImageBoundary, image, setImage } from "./imageBoundary";

installImageBoundary();

const ownerPath = "/api/account/supporter/profile-header";
const first = { ...profile, profileId: "10000000-0000-4000-8000-000000000001" };
const other = { ...profile, profileId: "20000000-0000-4000-8000-000000000002" };
const version = "30000000-0000-4000-8000-000000000003";
const viewerRef = "abcdefghijklmnopqrstuv";
const otherRef = "ABCDEFGHIJKLMNOPQRSTUV";
const ownerRequests = () =>
  requests.filter(({ url, init }) => url === ownerPath && init.method !== "POST");
const sessionRequests = () => requests.filter(({ url }) => url === "/api/account/session");
const operations = () =>
  requests.filter(({ url, init }) => url === ownerPath && init.method === "POST");
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const headerPreview = () =>
  dialog().querySelector<HTMLImageElement>('img[alt="ヘッダー画像のプレビュー"]');
const headerAction = (label: string) =>
  dialog().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const headerPicker = () =>
  dialog().querySelector<HTMLInputElement>('input[accept="image/jpeg,image/png,image/webp"]')!;
const headerDraftAction = (label: string) =>
  [...dialog().querySelectorAll("button")].find((button) => button.textContent?.trim() === label);
const headerSave = () => headerDraftAction("ヘッダー画像を保存");

function page() {
  return (
    <MemoryRouter initialEntries={["/account"]}>
      <AccountContext.Provider
        value={{
          user: first,
          sessionViewerRef: viewerRef,
          loading: false,
          error: null,
          isConfirmedSession: (candidate) => candidate === first,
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
  const metadataUrl = profileHeaderMetadataUrl(first.profileId);
  const imageUrl = profileHeaderImageUrl(first.profileId, version);
  requests.find(({ url }) => url === metadataUrl)!.respond({ imageUrl });
  await flush();
  requests
    .find(({ url }) => url === imageUrl)!
    .respond("image", 200, {
      "Content-Type": "image/webp",
    });
  await flush();
}

async function respondSession(user = first, ref = viewerRef) {
  sessionRequests().at(-1)!.respond({ user }, 200, { "X-Supporter-Viewer-Ref": ref });
  await flush();
}

async function openCamera() {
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
  await respondSession();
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
  act(() => window.dispatchEvent(new Event("focus")));
  expect(sessionRequests()).toHaveLength(2);
  expect(headerAction("ヘッダー画像を選ぶ")).toBeNull();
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

  await respondSession(other, otherRef);
  completeConversion();
  await flush();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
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

test.each(["画像変換", "本人と資格の再確認"])(
  "ファイル選択からの復帰で%sが先に終わっても、両方の完了後にカメラへ戻る",
  async (finishedFirst) => {
    const { camera, picker } = await openCamera();
    returnFromPicker();
    expect(camera.isConnected).toBe(false);
    expect(dialog().contains(picker)).toBe(true);

    const converted = holdImage();
    await selectFile();
    await converted.started;
    if (finishedFirst === "画像変換") {
      converted();
      await flush();
      expect(headerPreview()).toBeNull();
    }
    await respondSession();
    expect(document.activeElement === dialog()).toBe(true);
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
  await respondSession();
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
  await respondSession();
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
  await respondSession();
  expect(document.activeElement === dialog()).toBe(true);
  ownerRequests()[1]!.respond({ version, hasImage: true, canReplace: false, viewerRef });
  await flush();
  expect(document.activeElement === dialog()).toBe(true);
  expect(headerAction("別の画像を選ぶ")).toBeNull();
  expect(headerPreview()).toBeNull();
  expect(headerSave()?.disabled).toBe(true);
  expect(operations()).toHaveLength(0);

  act(() => window.dispatchEvent(new Event("focus")));
  await respondSession();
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
  await respondSession();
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
