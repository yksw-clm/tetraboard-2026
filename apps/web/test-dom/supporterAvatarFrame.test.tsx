import { expect, mock, spyOn, test } from "bun:test";
import { avatarPresets } from "@tetraboard/protocol";
import { MemoryRouter, Route, Routes } from "react-router";
import { AccountLayout } from "../src/features/account/AccountSession";
import { ProfilePage } from "../src/features/account/AccountPages";
import { OwnAvatarFrameProvider } from "../src/features/account/OwnAvatarFrameProvider";
import { AccountContext } from "../src/features/account/useAccount";
import {
  accountRequestGeneration,
  advanceAccountRequestGeneration,
} from "../src/features/account/accountRequestScope";
import { PlayerAvatar } from "../src/features/room/PlayerAvatar";
import { AppAvatar } from "../src/shared/ui/AppAvatar";
import { profile } from "../test/fixtures/account";
import { act, clock, enter, flush, press, render, requests, rerender } from "./harness";

const path = "/api/account/supporter/avatar-frame";
const viewerRef = "abcdefghijklmnopqrstuv";
const otherViewerRef = "ABCDEFGHIJKLMNOPQRSTUV";
const enabled = { available: true, enabled: true, viewerRef };
const disabled = { ...enabled, enabled: false };
const first = { ...profile, profileId: "10000000-0000-4000-8000-000000000001" };
const next = { ...profile, name: "別の本人", profileId: "20000000-0000-4000-8000-000000000002" };
const settingLabel = "Premium枠をつける";
const publicDescription =
  "オンの間は、ログインしていない人を含め、対局や棋譜、チャット、掲示板、大会、ランキング、公開プロフィールなどのアイコンに金色の枠が付き、サポーターであることが分かります。";
const confirmed = () => true;
const avatarFrame = '[data-avatar-frame="gold"]';
const accountFrame = (view: HTMLElement) =>
  view.querySelector(`[data-testid="account-profile-card"] ${avatarFrame}`);
const toggle = (view: HTMLElement) =>
  view.querySelector<HTMLInputElement>(`[role="switch"][aria-label="${settingLabel}"]`);
const reads = () => requests.filter(({ url, init }) => url === path && init.method !== "POST");
const saves = () => requests.filter(({ url, init }) => url === path && init.method === "POST");
const profileSaves = () =>
  requests.filter(({ url, init }) => url === "/api/account/profile" && init.method === "PATCH");

function page(
  user = first,
  ref = viewerRef,
  recheckSupporterSession?: () => boolean,
  setup = false,
) {
  return (
    <MemoryRouter initialEntries={[setup ? "/account/setup" : "/account"]}>
      <AccountContext.Provider
        value={{
          user,
          loading: false,
          error: null,
          generation: accountRequestGeneration(),
          identityGeneration: user === next ? 2 : 1,
          sessionViewerRef: ref,
          isConfirmedSession: confirmed,
          recheckSupporterSession,
          refresh: async () => {},
          update: () => {},
        }}
      >
        <OwnAvatarFrameProvider>
          <ProfilePage setup={setup} />
        </OwnAvatarFrameProvider>
      </AccountContext.Provider>
    </MemoryRouter>
  );
}

function openEditor(view: HTMLElement) {
  press(view, "プロフィールを編集");
  return document.querySelector<HTMLElement>('[role="dialog"]')!;
}

test("共通アバターは指定したときだけ金色の枠を付け、既存の寸法を保つ", () => {
  const view = render(
    <>
      <AppAvatar src={null} label="プロフィールアイコン" className="size-16" />
      <AppAvatar src={null} label="プロフィールアイコン" className="size-16" frame="gold" />
      <PlayerAvatar className="size-12" />
      <PlayerAvatar className="size-12" frame="gold" />
    </>,
  );
  for (const [index, size] of [
    [0, "size-16"],
    [2, "size-12"],
  ] as const) {
    const plain = view.children[index]!;
    const framed = view.children[index + 1]!;
    expect(plain.hasAttribute("data-avatar-frame")).toBe(false);
    expect(framed.getAttribute("data-avatar-frame")).toBe("gold");
    expect(plain.classList.contains(size)).toBe(true);
    expect(framed.classList.contains(size)).toBe(true);
  }
});

test.each([false, true])(
  "マイページの幅が狭い場合も広い場合も利用可能な本人の編集画面にだけ表示する (%s)",
  async (mobile) => {
    const original = window.matchMedia.bind(window);
    const media = spyOn(window, "matchMedia").mockImplementation((query) =>
      query === "(max-width: 650px)"
        ? (Object.assign(new EventTarget(), { media: query, matches: mobile }) as MediaQueryList)
        : original(query),
    );
    try {
      const view = render(page());
      const nonMemberDialog = openEditor(view);
      expect(toggle(nonMemberDialog)).toBeNull();
      expect(reads()[0]!.init.cache).toBe("no-store");
      reads()[0]!.respond({ ...enabled, available: false });
      await flush();
      expect(toggle(nonMemberDialog)).toBeNull();
      expect(accountFrame(view)).toBeNull();

      rerender(view, page(next, otherViewerRef));
      reads()[1]!.respond({ ...enabled, viewerRef: otherViewerRef });
      await flush();
      expect(toggle(document.body)).toBeNull();
      const dialog = openEditor(view);
      const input = toggle(dialog);
      expect(input?.checked).toBe(true);
      const imageDescription = [...dialog.querySelectorAll("form p")].find((paragraph) =>
        paragraph.textContent?.includes("変更・削除はプロフィールの保存で反映されます。"),
      );
      expect(imageDescription?.nextElementSibling?.contains(input)).toBe(true);
      const label = [...imageDescription!.nextElementSibling!.querySelectorAll("span")].find(
        (span) => span.textContent === settingLabel,
      );
      expect(label?.nextElementSibling?.textContent).toBe("Premium");
      const descriptionId = input?.getAttribute("aria-describedby");
      expect(descriptionId && document.getElementById(descriptionId)?.textContent).toBe(
        publicDescription,
      );
      expect(accountFrame(view)).not.toBeNull();
      expect(
        view.querySelector('nav[aria-label="下部ナビゲーション"] [data-avatar-frame="gold"]'),
      ).not.toBeNull();
    } finally {
      media.mockRestore();
    }
  },
);

test("ゲストの編集画面にスイッチや枠を出さない", async () => {
  const view = render(page({ ...first, isGuest: true }));
  const dialog = openEditor(view);
  await flush();
  expect(reads()).toHaveLength(0);
  expect(toggle(dialog)).toBeNull();
  expect(accountFrame(view)).toBeNull();
  expect(dialog.querySelector(avatarFrame)).toBeNull();
});

test("初回のプロフィール設定画面にスイッチを出さない", async () => {
  const view = render(page({ ...first, profileCompleted: false }, viewerRef, undefined, true));
  expect(view.textContent).toContain("プロフィールを作成");
  reads()[0]!.respond(enabled);
  await flush();
  expect(toggle(view)).toBeNull();
});

test("送信中もスイッチのフォーカスを保ち、失敗と成功の後も操作できる", async () => {
  const view = render(page());
  reads()[0]!.respond(enabled);
  await flush();
  const dialog = openEditor(view);
  await flush();
  const input = toggle(dialog)!;
  act(() => {
    input.focus();
    input.click();
  });
  expect(input.checked).toBe(false);
  expect(input.disabled).toBe(false);
  expect(input.getAttribute("aria-readonly")).toBe("true");
  expect(document.activeElement).toBe(input);
  expect(saves()[0]!.init.cache).toBe("no-store");
  expect(JSON.parse(String(saves()[0]!.init.body))).toEqual({ enabled: false, viewerRef });
  act(() => input.click());
  expect(saves()).toHaveLength(1);
  expect(input.checked).toBe(false);

  saves()[0]!.respond({}, 503);
  await flush();
  expect(input.checked).toBe(true);
  expect(input.getAttribute("aria-readonly")).toBeNull();
  expect(document.activeElement).toBe(input);
  expect(dialog.textContent).toContain("設定を保存できませんでした。");
  expect(accountFrame(view)).toBeNull();

  act(() => input.click());
  saves()[1]!.respond(disabled);
  await flush();
  expect(input.checked).toBe(false);
  expect(dialog.textContent).toContain("金色の枠を表示していません。");
  expect(accountFrame(view)).toBeNull();

  act(() => input.click());
  saves()[2]!.respond(enabled);
  await flush();
  expect(dialog.textContent).toContain("金色の枠を表示しています。ほかの人にも見えます。");
  expect(accountFrame(view)).not.toBeNull();
  expect(input.getAttribute("aria-readonly")).toBeNull();
  expect(document.activeElement).toBe(input);
  act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

test("待っている間にフォーカスを移したり編集を閉じたりしても、保存完了でスイッチに戻らない", async () => {
  const view = render(page());
  reads()[0]!.respond(enabled);
  await flush();
  const dialog = openEditor(view);
  const input = toggle(dialog)!;
  const name = dialog.querySelector<HTMLInputElement>('input[name="name"]')!;
  act(() => {
    input.focus();
    input.click();
    name.focus();
  });
  saves()[0]!.respond(disabled);
  await flush();
  expect(document.activeElement).toBe(name);

  act(() => {
    input.focus();
    input.click();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  await flush();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  const focusAfterClose = document.activeElement;
  saves()[1]!.respond(enabled);
  await flush();
  expect(document.activeElement).toBe(focusAfterClose);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

test("編集画面で枠の読み込みを再試行してもプロフィールは送信されない", async () => {
  const view = render(page());
  reads()[0]!.reject();
  await flush();
  expect(document.body.textContent).not.toContain("金色の枠の設定を読み込めませんでした。");
  const dialog = openEditor(view);
  const name = dialog.querySelector<HTMLInputElement>('input[name="name"]')!;
  enter(name, "未保存の名前");
  expect(toggle(dialog)).toBeNull();
  expect(dialog.textContent).toContain("金色の枠の設定を読み込めませんでした。");
  const retry = [...dialog.querySelectorAll("form button")].find(
    (button) => button.textContent === "再試行",
  );
  expect(retry?.getAttribute("type")).toBe("button");
  press(dialog, "再試行");
  reads()[1]!.respond(disabled);
  await flush();
  expect(dialog.textContent).not.toContain("金色の枠の設定を読み込めませんでした。");
  expect(toggle(dialog)?.checked).toBe(false);
  expect(accountFrame(view)).toBeNull();
  expect(profileSaves()).toHaveLength(0);
  expect(name.value).toBe("未保存の名前");
});

test("枠は画像と名前の下書きから独立して即時保存され、編集を閉じても保持する", async () => {
  const view = render(page());
  reads()[0]!.respond(disabled);
  await flush();
  const dialog = openEditor(view);
  const name = dialog.querySelector<HTMLInputElement>('input[name="name"]')!;
  const preset = dialog.querySelector<HTMLButtonElement>(
    `[aria-label="${avatarPresets[2].name}"]`,
  )!;
  enter(name, "未保存の名前");
  act(() => preset.click());
  act(() => toggle(dialog)!.click());
  expect(JSON.parse(String(saves()[0]!.init.body))).toEqual({ enabled: true, viewerRef });
  saves()[0]!.respond(enabled);
  await flush();
  expect(name.value).toBe("未保存の名前");
  expect(preset.getAttribute("aria-pressed")).toBe("true");
  expect(
    dialog
      .querySelector('[aria-label="アイコン画像を選択"]')
      ?.parentElement?.querySelector(avatarFrame),
  ).not.toBeNull();
  expect(accountFrame(view)).not.toBeNull();
  expect(view.querySelector(`nav[aria-label="下部ナビゲーション"] ${avatarFrame}`)).not.toBeNull();

  act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
  const reopened = openEditor(view);
  expect(toggle(reopened)?.checked).toBe(true);
  expect(reopened.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe(first.name);
  expect(
    reopened.querySelector(`[aria-label="${avatarPresets[2].name}"]`)?.getAttribute("aria-pressed"),
  ).toBe("false");
  expect(profileSaves()).toHaveLength(0);
  expect(reads()).toHaveLength(1);
});

test.each(["GET", "POST"])(
  "%s の照合値が別の本人なら設定を表示せず、セッションを再確認する",
  async (method) => {
    const recheck = mock(() => true);
    const view = render(page(first, viewerRef, recheck));
    const dialog = openEditor(view);
    if (method === "POST") {
      reads()[0]!.respond(disabled);
      await flush();
      act(() => toggle(dialog)!.click());
    }
    const request = method === "POST" ? saves()[0]! : reads()[0]!;
    request.respond({ ...enabled, viewerRef: otherViewerRef });
    await flush();
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(toggle(dialog)).toBeNull();
    expect(accountFrame(view)).toBeNull();
  },
);

test("別タブで本人が変わった場合は元の設定を消し、セッションを再確認する", async () => {
  const recheck = mock(() => true);
  const view = render(page(first, viewerRef, recheck));
  reads()[0]!.respond(enabled);
  await flush();
  const dialog = openEditor(view);
  act(() => toggle(dialog)!.click());
  const save = saves()[0]!;
  save.respond({ code: "session_changed" }, 409);
  await flush();
  expect(recheck).toHaveBeenCalledTimes(1);
  expect(toggle(dialog)).toBeNull();
  expect(accountFrame(view)).toBeNull();
  expect(dialog.textContent).not.toContain("設定を保存できませんでした。");
  expect(JSON.parse(String(save.init.body))).toEqual({ enabled: false, viewerRef });

  rerender(view, page(next, otherViewerRef, recheck));
  reads()[1]!.respond({ ...enabled, viewerRef: otherViewerRef });
  await flush();
  expect(toggle(openEditor(view))?.checked).toBe(true);
  expect(accountFrame(view)).not.toBeNull();
});

test("アカウント切り替えで古い取得と保存の応答を無効にする", async () => {
  const view = render(page());
  advanceAccountRequestGeneration();
  rerender(view, page(next, otherViewerRef));
  expect(reads()[0]!.init.signal?.aborted).toBe(true);
  const nextDialog = openEditor(view);
  reads()[1]!.respond({ ...disabled, viewerRef: otherViewerRef });
  await flush();
  reads()[0]!.respond(enabled);
  await flush();
  expect(toggle(nextDialog)?.checked).toBe(false);

  act(() => toggle(nextDialog)!.click());
  advanceAccountRequestGeneration();
  rerender(view, page());
  expect(saves()[0]!.init.signal?.aborted).toBe(true);
  const firstDialog = openEditor(view);
  reads()[2]!.respond(disabled);
  await flush();
  const name = firstDialog.querySelector<HTMLInputElement>('input[name="name"]')!;
  act(() => name.focus());
  saves()[0]!.respond({ ...enabled, viewerRef: otherViewerRef });
  await flush();
  expect(document.activeElement).toBe(name);
  expect(toggle(firstDialog)?.checked).toBe(false);
  expect(accountFrame(view)).toBeNull();
  expect(firstDialog.textContent).not.toContain("ほかの人にも見えます。");
});

test("履歴からの復元で表示をリセットし、復元前に開始した保存の結果を捨てる", async () => {
  const view = render(page());
  reads()[0]!.respond(enabled);
  await flush();
  const dialog = openEditor(view);
  act(() => toggle(dialog)!.click());
  act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  expect(saves()[0]!.init.signal?.aborted).toBe(true);
  expect(toggle(dialog)).toBeNull();
  saves()[0]!.respond(disabled);
  await flush();
  expect(toggle(dialog)).toBeNull();
  expect(accountFrame(view)).toBeNull();
  reads()[1]!.respond(enabled);
  await flush();
  expect(toggle(dialog)?.checked).toBe(true);
});

test("非表示からの初回復帰で本人を再照合し、保存後にも再取得して失敗時は枠を消す", async () => {
  const visibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  try {
    const view = render(page({ ...first, avatarUrl: null }));
    expect(reads()).toHaveLength(0);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    reads()[0]!.respond(enabled);
    await flush();
    const nav = view.querySelector('nav[aria-label="下部ナビゲーション"]')!;
    expect(nav.querySelector(avatarFrame)).not.toBeNull();
    expect(nav.querySelector(`${avatarFrame} img`)).toBeNull();

    clock.advance(44_000);
    const dialog = openEditor(view);
    act(() => toggle(dialog)!.click());
    expect(accountFrame(view)).toBeNull();
    clock.advance(2_000);
    expect(reads()).toHaveLength(1);
    saves()[0]!.respond(disabled);
    await flush();
    clock.advance(43_000);
    expect(reads()).toHaveLength(2);
    reads()[1]!.respond(enabled);
    await flush();
    expect(accountFrame(view)).not.toBeNull();
    clock.advance(45_000);
    clock.advance(10_000);
    expect(accountFrame(view)).toBeNull();
    expect(reads().at(-1)!.init.signal?.aborted).toBe(true);
  } finally {
    if (visibility) Object.defineProperty(document, "visibilityState", visibility);
    else Reflect.deleteProperty(document, "visibilityState");
  }
});

test("登録者のプロフィール保存後は本人を一度だけ照合し直し、ナビとマイページに枠を戻す", async () => {
  const view = render(
    <MemoryRouter initialEntries={["/account"]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/account" element={<ProfilePage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const sessionHeaders = { "X-Supporter-Viewer-Ref": viewerRef };
  sessions()[0]!.respond({ user: first }, 200, sessionHeaders);
  await flush();
  reads()[0]!.respond(enabled);
  await flush();
  expect(accountFrame(view)).not.toBeNull();
  const dialog = openEditor(view);
  expect(dialog.querySelector(avatarFrame)).not.toBeNull();
  press(dialog, "保存");
  const saved = { ...first, name: "更新した名前" };
  profileSaves()[0]!.respond(saved);
  expect(saves()).toHaveLength(0);
  await flush();
  expect(sessions()).toHaveLength(2);
  expect(accountFrame(view)).toBeNull();
  sessions()[1]!.respond({ user: saved }, 200, sessionHeaders);
  await flush();
  reads()[1]!.respond(enabled);
  await flush();
  expect(accountFrame(view)).not.toBeNull();
  expect(view.textContent).toContain(saved.name);
  expect(sessions()).toHaveLength(2);
});
