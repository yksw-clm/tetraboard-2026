import { expect, mock, test } from "bun:test";
import { useContext, type ContextType, type MouseEventHandler } from "react";
import { MemoryRouter } from "react-router";
import {
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  avatarFrameTimeoutMs,
} from "@tetraboard/protocol";
import { OwnAvatarFrameProvider } from "../src/features/account/OwnAvatarFrameProvider";
import {
  accountRequestGeneration,
  advanceAccountRequestGeneration,
} from "../src/features/account/accountRequestScope";
import {
  useOwnAvatarFrame,
  SupporterFrameContext,
} from "../src/features/account/useSupporterAvatarFrame";
import { AccountContext } from "../src/features/account/useAccount";
import { AppHeader } from "../src/shared/ui/AppHeader";
import { profile } from "../test/fixtures/account";
import { act, clock, flush, press, render, requests, rerender } from "./harness";

const path = "/api/account/supporter/avatar-frame";
const viewerRef = "abcdefghijklmnopqrstuv";
const otherViewerRef = "ABCDEFGHIJKLMNOPQRSTUV";
const member = { available: true, enabled: false, viewerRef };
const homeLabel = "TetraBoard ロビー";
const confirmSession = () => true;
const logo = (view: HTMLElement) =>
  view.querySelector<HTMLAnchorElement>(`a[aria-label="${homeLabel}"]`)!;
const hasPremium = (view: HTMLElement) => logo(view).textContent?.includes("Premium");

function FrameSetting() {
  const setting = useContext(SupporterFrameContext);
  const frame = useOwnAvatarFrame();
  return (
    <>
      {frame && <output>金枠あり</output>}
      {setting?.available && (
        <button disabled={setting.saving} onClick={() => void setting.save(!setting.enabled)}>
          金枠を切り替える
        </button>
      )}
    </>
  );
}

function page(
  session: Partial<NonNullable<ContextType<typeof AccountContext>>> = {},
  onLogoClick?: MouseEventHandler<HTMLAnchorElement>,
) {
  return (
    <MemoryRouter initialEntries={["/games/shogi"]}>
      <AccountContext.Provider
        value={{
          user: profile,
          loading: false,
          error: null,
          generation: accountRequestGeneration(),
          identityGeneration: 1,
          sessionViewerRef: viewerRef,
          isConfirmedSession: confirmSession,
          refresh: async () => {},
          update: () => {},
          ...session,
        }}
      >
        <OwnAvatarFrameProvider>
          <AppHeader homeTo="/" homeLabel={homeLabel} onLogoClick={onLogoClick} />
          <FrameSetting />
        </OwnAvatarFrameProvider>
      </AccountContext.Provider>
    </MemoryRouter>
  );
}

test("金枠をオフにした会員にも既存の照会だけで Premium を表示し、ロゴリンクの名前と動作を保つ", async () => {
  const onLogoClick = mock<MouseEventHandler<HTMLAnchorElement>>((event) => event.preventDefault());
  const view = render(page({}, onLogoClick));
  expect(hasPremium(view)).toBe(false);
  expect(logo(view).getAttribute("aria-describedby")).toBeNull();
  expect(requests.map(({ url }) => url)).toEqual([path]);

  requests[0]!.respond(member);
  await flush();
  expect(hasPremium(view)).toBe(true);
  const description = logo(view).getAttribute("aria-describedby");
  expect(description && document.getElementById(description)?.textContent).toBe("Premium");
  expect(logo(view).getAttribute("href")).toBe("/");
  act(() => logo(view).click());
  expect(onLogoClick).toHaveBeenCalledTimes(1);
  expect(view.textContent).not.toContain("金枠あり");
  expect(requests.map(({ url }) => url)).toEqual([path]);

  clock.advance(avatarFrameRefreshMs);
  requests[1]!.respond({ ...member, available: false, enabled: true });
  await flush();
  expect(hasPremium(view)).toBe(false);
  expect(logo(view).getAttribute("aria-describedby")).toBeNull();
  expect(requests.map(({ url }) => url)).toEqual([path, path]);
});

test.each([
  ["未ログイン", { user: null }],
  ["ゲスト", { user: { ...profile, isGuest: true } }],
  ["本人の確認中", { loading: true }],
  ["本人の確認失敗", { error: "ログイン状態を確認できません。" }],
  ["未確認の本人", { isConfirmedSession: () => false }],
  ["照合値なし", { sessionViewerRef: undefined }],
] as const)("%s では Premium を表示せず、資格を照会しない", (_, session) => {
  const view = render(page(session));
  expect(hasPremium(view)).toBe(false);
  expect(requests).toHaveLength(0);
});

test("照会の期限に達した時点で Premium を外し、既存の金枠設定は操作できる", async () => {
  const view = render(page());
  requests[0]!.respond(member);
  await flush();
  // 定期照会が遅れた場合でも、前回の結果が表示できる期限は変わりません。
  clock.advance(avatarFrameMaxAgeMs - 1, { delayed: true });
  expect(requests).toHaveLength(2);
  expect(hasPremium(view)).toBe(true);
  clock.advance(1);
  expect(hasPremium(view)).toBe(false);
  clock.advance(1);
  expect(hasPremium(view)).toBe(false);
  expect(view.textContent).toContain("金枠を切り替える");

  requests[1]!.respond(member);
  await flush();
  expect(hasPremium(view)).toBe(true);
});

test("表示とフォーカスの復帰を一度の照会にまとめ、失敗しても期限まで Premium と金枠を保つ", async () => {
  const view = render(page());
  requests[0]!.respond({ ...member, enabled: true });
  await flush();
  clock.advance(avatarFrameRefreshMs - 1000);

  act(() => document.dispatchEvent(new Event("visibilitychange")));
  act(() => window.dispatchEvent(new Event("focus")));
  expect(requests).toHaveLength(2);
  expect(hasPremium(view)).toBe(true);
  expect(view.textContent).toContain("金枠あり");

  clock.advance(avatarFrameTimeoutMs);
  expect(requests[1]!.init.signal?.aborted).toBe(true);
  expect(hasPremium(view)).toBe(true);
  clock.advance(avatarFrameMaxAgeMs - clock.now - 1);
  expect(view.textContent).toContain("金枠あり");
  clock.advance(1);
  expect(hasPremium(view)).toBe(false);
  expect(view.textContent).not.toContain("金枠あり");
});

test.each([200, 401])(
  "復帰の照会が %s で資格を確認できなければ Premium を外し、履歴復元では確認し直す",
  async (status) => {
    const view = render(page());
    requests[0]!.respond(member);
    await flush();
    act(() => window.dispatchEvent(new Event("focus")));
    expect(hasPremium(view)).toBe(true);
    requests[1]!.respond({ ...member, available: false }, status);
    await flush();
    expect(hasPremium(view)).toBe(false);

    act(() => window.dispatchEvent(new Event("focus")));
    requests[2]!.respond(member);
    await flush();
    act(() => window.dispatchEvent(new Event("pagehide")));
    expect(hasPremium(view)).toBe(false);
    expect(requests).toHaveLength(3);
    act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    expect(requests).toHaveLength(4);
    expect(hasPremium(view)).toBe(false);
  },
);

test.each(["通信エラー", "タイムアウト"])(
  "資格の更新が%sなら期限前でも Premium を外す",
  async (failure) => {
    const view = render(page());
    requests[0]!.respond(member);
    await flush();
    expect(hasPremium(view)).toBe(true);

    clock.advance(avatarFrameRefreshMs);
    if (failure === "通信エラー") requests[1]!.reject();
    else clock.advance(avatarFrameTimeoutMs);
    await flush();
    expect(clock.now).toBeLessThan(avatarFrameMaxAgeMs);
    expect(hasPremium(view)).toBe(false);
  },
);

test("金枠設定の保存中と失敗後は Premium を外し、照合できた保存結果で表示を戻す", async () => {
  const view = render(page());
  requests[0]!.respond({ ...member, enabled: true });
  await flush();
  expect(hasPremium(view)).toBe(true);

  press(view, "金枠を切り替える");
  expect(hasPremium(view)).toBe(false);
  requests[1]!.respond({}, 503);
  await flush();
  expect(hasPremium(view)).toBe(false);

  press(view, "金枠を切り替える");
  requests[2]!.respond(member);
  await flush();
  expect(hasPremium(view)).toBe(true);
  expect(view.textContent).not.toContain("金枠あり");
  expect(requests.map(({ init }) => init.method)).toEqual([undefined, "POST", "POST"]);
});

test("本人・確認世代・照合値が変わったら資格を照会し直し、古い取得と照合値が違う応答を捨てる", async () => {
  const view = render(page());
  requests[0]!.respond(member);
  await flush();
  expect(hasPremium(view)).toBe(true);

  advanceAccountRequestGeneration();
  rerender(view, page());
  expect(hasPremium(view)).toBe(false);

  const other = {
    user: { ...profile, profileId: "20000000-0000-4000-8000-000000000002" },
    identityGeneration: 2,
    sessionViewerRef: otherViewerRef,
  };
  rerender(view, page(other));
  requests[1]!.respond(member);
  await flush();
  expect(requests[1]!.init.signal?.aborted).toBe(true);
  expect(hasPremium(view)).toBe(false);
  requests[2]!.respond({ ...member, viewerRef: otherViewerRef });
  await flush();
  expect(hasPremium(view)).toBe(true);

  rerender(view, page({ ...other, sessionViewerRef: viewerRef }));
  expect(hasPremium(view)).toBe(false);
  requests[3]!.respond({ ...member, viewerRef: otherViewerRef });
  await flush();
  expect(hasPremium(view)).toBe(false);
});
