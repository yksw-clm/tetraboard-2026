import { afterEach, expect, spyOn, test } from "bun:test";
import { BrowserSettingsButton } from "../src/shared/ui/BrowserSettings";
import { StampVisibilitySetting } from "../src/shared/ui/BrowserSettingsControls";
import { AppHeader } from "../src/shared/ui/AppHeader";
import { browserSettings, browserSettingsKey } from "../src/shared/browserSettings";
import { roomSounds } from "../src/shared/soundEffects";
import { act, clock, render, flush, wrap } from "./harness";

afterEach(() => {
  act(() =>
    browserSettings.update({
      soundEnabled: true,
      stampsVisible: true,
      boardAnimationsEnabled: true,
    }),
  );
});
function switches() {
  return [...document.querySelectorAll<HTMLInputElement>('[role="switch"]')];
}
async function open(view: HTMLElement) {
  await act(async () => {
    view.querySelector<HTMLButtonElement>('[aria-label="表示・サウンド設定"]')!.click();
    await import("../src/shared/ui/BrowserSettingsDialogContent");
  });
}

test("共通ヘッダーのゲスト向け入口から保存し、閉じても維持してフォーカスを戻す", async () => {
  const view = render(wrap()(<AppHeader homeTo="/games/shogi" homeLabel="ロビー" theme="shogi" />));
  await open(view);
  expect(switches()).toHaveLength(3);
  await act(async () => {
    await import("../src/shared/ui/BoardAppearanceSetting");
  });
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("このブラウザで共通の設定です。");
  expect(dialog.querySelector('[role="radiogroup"]')).toBeNull();
  expect(switches().every((button) => button.checked)).toBe(true);
  act(() => switches()[0]!.click());
  expect(JSON.parse(localStorage.getItem(browserSettingsKey)!)).toEqual({
    soundEnabled: false,
    stampsVisible: true,
    boardAnimationsEnabled: true,
  });
  expect(document.querySelector('[role="dialog"]')!.closest(".game-theme-shogi")).not.toBeNull();
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
  clock.advance(500);
  await flush();
  expect(document.activeElement).toBe(view.querySelector('[aria-label="表示・サウンド設定"]'));
  await open(view);
  expect(switches()[0]!.checked).toBe(false);
});

test("共通設定とパネル用設定を共有し、別タブのOFFで再生を停止するがONで有効化を代替しない", async () => {
  const stop = spyOn(roomSounds, "stop");
  const activate = spyOn(roomSounds, "activate");
  try {
    const view = render(
      <>
        <BrowserSettingsButton />
        <StampVisibilitySetting compact />
      </>,
    );
    await open(view);
    const raw = '{"soundEnabled":false,"stampsVisible":false,"boardAnimationsEnabled":false}';
    localStorage.setItem(browserSettingsKey, raw);
    act(() =>
      window.dispatchEvent(
        new window.StorageEvent("storage", { key: browserSettingsKey, newValue: raw }),
      ),
    );
    expect(stop).toHaveBeenCalled();
    expect(switches()).toHaveLength(4);
    expect(switches().every((button) => !button.checked)).toBe(true);
    const next = '{"soundEnabled":true,"stampsVisible":false,"boardAnimationsEnabled":false}';
    localStorage.setItem(browserSettingsKey, next);
    act(() =>
      window.dispatchEvent(
        new window.StorageEvent("storage", { key: browserSettingsKey, newValue: next }),
      ),
    );
    expect(activate).not.toHaveBeenCalled();
    const stamps = switches().filter(
      (button) => button.getAttribute("aria-label") === "カード上のスタンプ表示",
    );
    expect(stamps).toHaveLength(2);
    act(() => stamps[0]!.click());
    expect(stamps.every((button) => button.checked)).toBe(true);
  } finally {
    stop.mockRestore();
    activate.mockRestore();
  }
});

test("保存不能でも切替・閉鎖・復帰で値を保持し、次の保存成功で補足を消す", async () => {
  const view = render(<BrowserSettingsButton />);
  await open(view);
  const original = localStorage.setItem;
  Object.defineProperty(localStorage, "setItem", {
    configurable: true,
    value: () => {
      throw Error("denied");
    },
  });
  try {
    act(() => switches()[0]!.click());
    expect(document.body.textContent).toContain("次回の読み込み後は保持されない");
    act(() => window.dispatchEvent(new Event("pageshow")));
    expect(switches()[0]!.checked).toBe(false);
  } finally {
    Object.defineProperty(localStorage, "setItem", { configurable: true, value: original });
  }
  act(() => switches()[1]!.click());
  expect(document.body.textContent).not.toContain("次回の読み込み後は保持されない");
  expect(JSON.parse(localStorage.getItem(browserSettingsKey)!)).toEqual({
    soundEnabled: false,
    stampsVisible: false,
    boardAnimationsEnabled: true,
  });
});

test("着手アニメーションを設定からOFFにして保存し、開き直しても維持する", async () => {
  const view = render(<BrowserSettingsButton />);
  await open(view);
  const animation = switches().find(
    (input) => input.getAttribute("aria-label") === "着手アニメーション",
  )!;
  expect(animation.checked).toBe(true);
  act(() => animation.click());
  expect(animation.checked).toBe(false);
  expect(browserSettings.getSnapshot().boardAnimationsEnabled).toBe(false);
  expect(JSON.parse(localStorage.getItem(browserSettingsKey)!)).toEqual({
    soundEnabled: true,
    stampsVisible: true,
    boardAnimationsEnabled: false,
  });
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
  clock.advance(500);
  await flush();
  await open(view);
  expect(
    switches().find((input) => input.getAttribute("aria-label") === "着手アニメーション")!.checked,
  ).toBe(false);
});

test("保存済みOFFの復帰同期と保存キー削除を反映し、別キーの通知は無視する", () => {
  const view = render(<StampVisibilitySetting />);
  localStorage.setItem(browserSettingsKey, '{"soundEnabled":false,"stampsVisible":false}');
  act(() => window.dispatchEvent(new Event("pageshow")));
  expect(view.querySelector<HTMLInputElement>('[role="switch"]')!.checked).toBe(false);
  act(() =>
    window.dispatchEvent(new window.StorageEvent("storage", { key: "other", newValue: null })),
  );
  expect(browserSettings.getSnapshot().soundEnabled).toBe(false);
  localStorage.removeItem(browserSettingsKey);
  act(() =>
    window.dispatchEvent(
      new window.StorageEvent("storage", { key: browserSettingsKey, newValue: null }),
    ),
  );
  expect(view.querySelector<HTMLInputElement>('[role="switch"]')!.checked).toBe(true);
});
