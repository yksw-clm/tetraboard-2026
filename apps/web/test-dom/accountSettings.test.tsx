import { expect, spyOn, test } from "bun:test";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AccountLayout } from "../src/features/account/AccountSession";
import { LoginPage, ProfilePage } from "../src/features/account/AccountPages";
import { AccountSettingsPage } from "../src/features/account/AccountSettingsPage";
import { DeletionPage } from "../src/features/privacy/DeletionPage";
import { readLinkAttempt, rememberLinkAttempt } from "../src/features/account/loginProviders";
import {
  readRegistrationReturn,
  saveRegistrationReturn,
} from "../src/features/account/registrationReturn";
import type { AccountProfile } from "@tetraboard/protocol";
import { profile as accountFixture } from "../test/fixtures/account";
import {
  focusAfterSessionInterval,
  act,
  clock,
  flush,
  press,
  render,
  requests,
  rerender,
} from "./harness";

const providersPath = "/api/account/login-providers";
const lists = () => requests.filter(({ url }) => url === providersPath);
const starts = () => requests.filter(({ url }) => url === providersPath + "/link");
const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
const profile = { ...accountFixture, profileId: "10000000-0000-4000-8000-000000000001" };
const otherProfile = {
  ...profile,
  profileId: "10000000-0000-4000-8000-000000000002",
  name: "別の本人",
  username: "another_player",
};
const attemptId = "20000000-0000-4000-8000-000000000001";
const newerAttemptId = "20000000-0000-4000-8000-000000000002";
const returnPath = (result: string, id = attemptId) =>
  `/account?linkResult=${result}&linkAttempt=${id}`;
const googleUrl = "https://accounts.google.com/o/oauth2/v2/auth?state=google-state";
const discordUrl = "https://discord.com/api/oauth2/authorize?state=discord-state";
const xUrl = "https://x.com/i/oauth2/authorize?state=x-state";

function openSettings(entry = "/account/settings", strict = false, accountLoader?: () => unknown) {
  const router = createMemoryRouter(
    [
      {
        element: <AccountLayout />,
        children: [
          { path: "/account", element: <ProfilePage />, loader: accountLoader },
          { path: "/account/settings", element: <AccountSettingsPage /> },
          { path: "/account/setup", element: <ProfilePage setup /> },
          { path: "/account/deletion", element: <DeletionPage /> },
          { path: "/login", element: <LoginPage /> },
          { path: "/games/four-shogi", element: <p>四人将棋ロビー</p> },
        ],
      },
    ],
    { initialEntries: [entry] },
  );
  const app = <RouterProvider router={router} />;
  const view = render(strict ? <StrictMode>{app}</StrictMode> : app);
  const navigate = async (path: string) => {
    act(() => void router.navigate(path));
    await flush();
  };
  return { router, view, navigate };
}

async function confirm(user: AccountProfile | null = profile) {
  sessions().at(-1)!.respond({ user });
  await flush();
}

async function respondList(providers: readonly string[]) {
  const request = lists().at(-1)!;
  const profileId = new Headers(request.init.headers).get("X-Account-Profile-Id");
  request.respond({ providers, profileId });
  await flush();
}

function focusWindow() {
  focusAfterSessionInterval();
}

test.each([
  {
    providers: ["google"],
    labels: ["Google で連携済み", "Discord を連携する"],
    disabled: [true, false],
  },
  {
    providers: ["discord"],
    labels: ["Google を連携する", "Discord で連携済み"],
    disabled: [false, true],
  },
  {
    providers: ["google", "discord"],
    labels: ["Google で連携済み", "Discord で連携済み"],
    disabled: [true, true],
  },
])(
  "ログイン方法をGoogle・Discordの順で表示し、連携済みは押せない: $providers",
  async ({ providers, labels, disabled }) => {
    const { view } = openSettings();
    expect(view.textContent).toContain("ログイン状態を確認しています");
    expect(lists()).toHaveLength(0);
    await confirm();
    expect(view.textContent).toContain("ログイン方法を読み込んでいます");
    expect(view.querySelector("main li button")).toBeNull();
    await respondList(providers);
    const buttons = [...view.querySelectorAll<HTMLButtonElement>("main li button")];
    expect(buttons.map((button) => button.textContent)).toEqual([...labels]);
    expect(buttons.map((button) => button.disabled)).toEqual([...disabled]);
    const icons = buttons.map((button) => button.querySelector("img")!);
    expect(icons.map((icon) => icon.getAttribute("src"))).toEqual([
      "/assets/auth/google.png",
      "/assets/auth/discord.svg",
    ]);
    expect(icons.every((icon) => icon.closest('[aria-hidden="true"]') !== null)).toBe(true);
    act(() => {
      for (const button of buttons.filter((item) => item.disabled)) button.click();
    });
    expect(starts()).toHaveLength(0);
    expect(
      view.textContent?.includes("連携すると、どの方法でも同じアカウントにログインできます。"),
    ).toBe(disabled.some((isDisabled) => !isDisabled));
  },
);

test.each([
  { providers: [] },
  { providers: ["unknown"] },
  { providers: ["discord", "google"] },
  { providers: ["google", "google"] },
  { providers: null },
])(
  "空または異常な一覧では連携ボタンを出さず再読み込みできる: $providers",
  async ({ providers }) => {
    const { view } = openSettings();
    await confirm();
    lists()[0]!.respond({ providers, profileId: profile.profileId });
    await flush();
    expect(view.textContent).toContain("ログイン方法を確認できませんでした");
    expect(view.querySelector("main li button")).toBeNull();
    press(view, "再読み込み");
    await respondList(["google"]);
    expect(view.textContent).toContain("Discord を連携する");
  },
);

test("X だけの登録者の一覧を表示し、追加した Google の本人確認として X の認可へ進める", async () => {
  const meta = document.createElement("meta");
  meta.name = "tetraboard-login-providers";
  meta.content = "google twitter discord";
  document.head.append(meta);
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    const { view } = openSettings();
    await confirm();
    await respondList(["twitter"]);
    const buttons = [...view.querySelectorAll<HTMLButtonElement>("main li button")];
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Google を連携する",
      "Xで連携済み",
      "Discord を連携する",
    ]);
    expect(buttons.map((button) => button.disabled)).toEqual([false, true, false]);
    expect(view.querySelector("main ul")?.classList.contains("@min-[560px]:grid-cols-3")).toBe(
      true,
    );
    expect(view.textContent).toContain("Xが使えないときに備えて、GoogleやDiscordも連携できます。");
    press(view, "Google を連携する");
    starts()[0]!.respond({ status: "redirect", url: xUrl, attemptId });
    await flush();
    expect(assign).toHaveBeenCalledWith(xUrl);
  } finally {
    assign.mockRestore();
    meta.remove();
  }
});

test("X の設定がなくても X を含む一覧を読み込める", async () => {
  const { view } = openSettings();
  await confirm();
  await respondList(["google", "twitter"]);
  expect([...view.querySelectorAll("main li button")].map((button) => button.textContent)).toEqual([
    "Google で連携済み",
    "Discord を連携する",
  ]);
  expect(view.textContent).not.toContain("Xが使えないときに備えて");
});

test("一覧が通信に失敗しても設定から既存の退会画面へ進み、履歴で戻ると再取得する", async () => {
  const { router, view } = openSettings();
  await confirm();
  lists()[0]!.reject(new TypeError("offline"));
  await flush();
  expect(view.textContent).toContain("ログイン方法を確認できませんでした");
  act(() => view.querySelector<HTMLAnchorElement>('a[href="/account/deletion"]')!.click());
  await flush();
  expect(router.state.location.pathname).toBe("/account/deletion");
  expect(requests.filter(({ url }) => url.startsWith("/api/account/deletion"))).toMatchObject([
    { url: "/api/account/deletion/confirmation" },
  ]);
  act(() => void router.navigate(-1));
  await flush();
  expect(router.state.location.pathname).toBe("/account/settings");
  expect(lists()).toHaveLength(2);
});

test.each([
  { source: "google", target: "discord", label: "Discord を連携する", url: googleUrl },
  { source: "discord", target: "google", label: "Google を連携する", url: discordUrl },
])(
  "専用POSTを1回送って現在の認証方法の認可先へ同じタブで移る: $source",
  async ({ source, target, label, url }) => {
    const assign = spyOn(window.location, "assign").mockImplementation(() => {});
    try {
      const { view } = openSettings();
      await confirm();
      await respondList([source]);
      press(view, label);
      const buttons = [...view.querySelectorAll<HTMLButtonElement>("main li button")];
      expect(buttons.every((button) => button.disabled)).toBe(true);
      expect(
        buttons
          .filter((button) => button.hasAttribute("data-pending"))
          .map((button) => button.textContent),
      ).toEqual([label]);
      press(view, label);
      expect(starts()).toHaveLength(1);
      expect(starts()[0]!.init).toMatchObject({
        method: "POST",
        credentials: "same-origin",
        body: JSON.stringify({ provider: target, profileId: profile.profileId }),
        headers: { "Content-Type": "application/json" },
      });
      expect(requests.some(({ url }) => url === "/api/auth/sign-in/social")).toBe(false);
      starts()[0]!.respond({ status: "redirect", url, attemptId });
      await flush();
      expect(assign).toHaveBeenCalledTimes(1);
      expect(assign).toHaveBeenCalledWith(url);
      expect(readLinkAttempt()).toMatchObject({
        id: attemptId,
        identity: profile.profileId,
        provider: target,
      });
    } finally {
      assign.mockRestore();
    }
  },
);

test.each([
  { status: 400, body: {} },
  { status: 403, body: {} },
  { status: 503, body: {} },
  { status: 200, body: { status: "redirect", url: "/account?linkResult=linked" } },
  { status: 200, body: { status: "redirect", url: "https://accounts.google.com/other" } },
  {
    status: 200,
    body: { status: "redirect", url: "https://accounts.google.com.evil.test/o/oauth2/v2/auth" },
  },
  { status: 200, body: { status: "redirect", url: "https://me@discord.com/api/oauth2/authorize" } },
  { status: 200, body: { status: "redirect", url: "https://x.com/i/oauth2/other" } },
  { status: 200, body: { status: "unknown", url: googleUrl } },
])("開始の失敗や想定外の応答を案内し、明示操作まで再送しない: %j", async ({ status, body }) => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    const { view } = openSettings();
    await confirm();
    await respondList(["google"]);
    press(view, "Discord を連携する");
    starts()[0]!.respond(body, status);
    await flush();
    expect(assign).not.toHaveBeenCalled();
    expect(readLinkAttempt()).toBeNull();
    expect(view.textContent).toContain("連携を開始できませんでした");
    expect(starts()).toHaveLength(1);
    press(view, "Discord を連携する");
    expect(starts()).toHaveLength(2);
  } finally {
    assign.mockRestore();
  }
});

test("開始時に連携済みなら一覧を再取得し、確認した状態とともに通知する", async () => {
  const { view } = openSettings();
  await confirm();
  await respondList(["google"]);
  press(view, "Discord を連携する");
  starts()[0]!.respond({ status: "already_linked" });
  await flush();
  expect(lists()).toHaveLength(2);
  expect(view.textContent).not.toContain("このログイン方法はすでに連携済みです");
  await respondList(["google", "discord"]);
  expect(view.textContent).toContain("このログイン方法はすでに連携済みです");
  expect(view.textContent).not.toContain("Discord を連携する");
});

test("開始中に通信が切れても自動再送せず、もう一度開始できる", async () => {
  const { view } = openSettings();
  await confirm();
  await respondList(["google"]);
  press(view, "Discord を連携する");
  starts()[0]!.reject(new TypeError("offline"));
  await flush();
  expect(view.textContent).toContain("連携を開始できませんでした");
  expect(starts()).toHaveLength(1);
  press(view, "Discord を連携する");
  expect(starts()).toHaveLength(2);
});

test.each([
  { result: "linked", message: "ログイン方法を追加しました", providers: ["google", "discord"] },
  {
    result: "already_linked",
    message: "このログイン方法はすでに連携済みです",
    providers: ["google", "discord"],
  },
  {
    result: "in_use",
    message: "別の TetraBoard アカウントで使われています",
    providers: ["google"],
  },
  { result: "cancelled", message: "連携をキャンセルしました", providers: ["google"] },
  { result: "restart", message: "手続きを最初からやり直してください", providers: ["google"] },
  { result: "unavailable", message: "連携の結果を確認できませんでした", providers: ["google"] },
])(
  "認可から戻ると、最新の一覧と開始した本人に紐づく結果を表示する: $result",
  async ({ result, message, providers }) => {
    rememberLinkAttempt(attemptId, profile.profileId, "discord");
    const { router, view } = openSettings(returnPath(result), true);
    await confirm();
    const arrived = ({ location, navigation }: typeof router.state) =>
      navigation.state === "idle" && location.pathname === "/account/settings" && !location.search;
    if (!arrived(router.state)) {
      await new Promise<void>((resolve) => {
        const unsubscribe = router.subscribe((state) => {
          if (!arrived(state)) return;
          unsubscribe();
          resolve();
        });
      });
      await flush();
    }
    expect(router.state.location).toMatchObject({ pathname: "/account/settings", search: "" });
    expect(view.textContent).not.toContain(message);
    await respondList(providers);
    expect(view.textContent).toContain(message);
    expect(readLinkAttempt()).toBeNull();
  },
);

test("復帰した案内は同一本人のfocus再確認や通常のentry keyをまたいで保持し、本人が変われば消える", async () => {
  rememberLinkAttempt(attemptId, profile.profileId, "discord");
  const { view, navigate } = openSettings(returnPath("linked"), true);
  await confirm();
  await respondList(["google", "discord"]);
  const message = "ログイン方法を追加しました";
  expect(view.textContent).toContain(message);
  await navigate("/account/settings");
  focusWindow();
  await confirm();
  await respondList(["google", "discord"]);
  expect(view.textContent).toContain(message);
  focusWindow();
  await confirm(otherProfile);
  await respondList(["discord"]);
  expect(view.textContent).not.toContain(message);
  focusWindow();
  await confirm();
  await respondList(["google", "discord"]);
  expect(view.textContent).not.toContain(message);
});

test("確認に失敗した復帰は成功を表示せず、再読み込み後に確かめてから案内する", async () => {
  rememberLinkAttempt(attemptId, profile.profileId, "discord");
  const { view } = openSettings(returnPath("linked"));
  await confirm();
  lists()[0]!.respond({}, 503);
  await flush();
  expect(view.textContent).not.toContain("ログイン方法を追加しました");
  expect(view.textContent).toContain("ログイン方法を確認できませんでした");
  press(view, "再読み込み");
  await respondList(["google"]);
  expect(view.textContent).not.toContain("ログイン方法を追加しました");
  expect(view.textContent).toContain("連携の結果を確認できませんでした");
  press(view, "再読み込み");
  await respondList(["google", "discord"]);
  expect(view.textContent).toContain("ログイン方法を追加しました");
});

test("一覧取得に失敗した復帰の取消は、再試行で本人を照合してから案内する", async () => {
  rememberLinkAttempt(attemptId, profile.profileId, "discord");
  const { view } = openSettings(returnPath("cancelled"));
  await confirm();
  lists()[0]!.respond({}, 503);
  await flush();
  expect(view.textContent).not.toContain("連携をキャンセルしました");
  expect(view.textContent).toContain("ログイン方法を確認できませんでした");
  expect(readLinkAttempt()?.id).toBe(attemptId);
  press(view, "再読み込み");
  await respondList(["google"]);
  expect(view.textContent).toContain("連携をキャンセルしました");
  expect(readLinkAttempt()).toBeNull();
});

test("開始のない成功クエリ、別の本人、期限切れは一覧だけを表示する", async () => {
  for (const initiation of ["missing", "other", "expired"]) {
    if (initiation === "other") rememberLinkAttempt(attemptId, otherProfile.profileId, "discord");
    if (initiation === "expired") {
      rememberLinkAttempt(attemptId, profile.profileId, "discord");
      clock.advance(10 * 60_000);
    }
    const { view } = openSettings(returnPath("linked"));
    await confirm();
    await respondList(["google", "discord"]);
    expect(view.textContent).not.toContain("ログイン方法を追加しました");
    expect(view.querySelectorAll("main li")).toHaveLength(2);
    rerender(view, null);
  }
});

test("一度消費した復帰や過去の履歴では通知せず、新しい開始なら同じ結果を案内できる", async () => {
  const url = returnPath("cancelled");
  const message = "連携をキャンセルしました";
  rememberLinkAttempt(attemptId, profile.profileId, "discord");
  const { view, router, navigate } = openSettings(url);
  await confirm();
  await respondList(["google"]);
  expect(view.textContent).toContain(message);
  await navigate("/games/four-shogi");
  act(() => void router.navigate(-1));
  await flush();
  await respondList(["google"]);
  expect(view.textContent).not.toContain(message);
  await navigate(url);
  await respondList(["google"]);
  expect(view.textContent).not.toContain(message);
  rememberLinkAttempt(newerAttemptId, profile.profileId, "discord");
  await navigate(url);
  await respondList(["google"]);
  expect(view.textContent).not.toContain(message);
  expect(readLinkAttempt()?.id).toBe(newerAttemptId);
  await navigate("/account?linkResult=cancelled");
  await respondList(["google"]);
  expect(view.textContent).not.toContain(message);
  expect(readLinkAttempt()?.id).toBe(newerAttemptId);
  await navigate(returnPath("cancelled", newerAttemptId));
  await respondList(["google"]);
  expect(view.textContent).toContain(message);
  expect(readLinkAttempt()).toBeNull();
});

test("一覧を再試行する前に操作の期限が過ぎると、最新の一覧だけを表示する", async () => {
  rememberLinkAttempt(attemptId, profile.profileId, "discord");
  const { view } = openSettings(returnPath("cancelled"));
  await confirm();
  lists()[0]!.respond({}, 503);
  await flush();
  clock.advance(10 * 60_000);
  press(view, "再読み込み");
  await respondList(["google"]);
  expect(view.textContent).not.toContain("連携をキャンセルしました");
  expect(view.textContent).toContain("Discord を連携する");
});

test.each([
  "/account",
  "/account?linkResult=unknown",
  "/account?linkResult=linked&linkResult=linked",
  "/account?error=cancelled&linkResult=linked",
  "/account?linkResult=linked&source=other",
  "/account/deletion?error=cancelled&linkResult=linked",
])("通常の復帰や想定外のクエリは設定へ振り分けない: %s", async (path) => {
  const { router } = openSettings(path);
  await confirm();
  expect(router.state.location.pathname + router.state.location.search).toBe(path);
  expect(lists()).toHaveLength(0);
});

test("専用の復帰では通常ログインの復帰情報を消費しない", async () => {
  saveRegistrationReturn({ path: "/games/four-shogi" }, true);
  const { router, navigate } = openSettings("/account?linkResult=restart");
  await confirm();
  await respondList(["google"]);
  expect(router.state.location.pathname).toBe("/account/settings");
  expect(readRegistrationReturn()?.path).toBe("/games/four-shogi");
  await navigate("/account");
  expect(router.state.location.pathname).toBe("/games/four-shogi");
  expect(readRegistrationReturn()).toBeNull();
});

test.each([
  { user: null, destination: "/login" },
  { user: { ...profile, isGuest: true }, destination: "/account" },
])(
  "未ログインまたはゲストは本人用APIを呼ばず既存の画面へ進む: $destination",
  async ({ user, destination }) => {
    const { router, view } = openSettings();
    await confirm(user);
    expect(router.state.location.pathname).toBe(destination);
    expect(lists()).toHaveLength(0);
    expect(view.querySelector('main a[href="/account/deletion"]')).toBeNull();
  },
);

test.each([
  { code: "profile_setup_required", search: "" },
  { code: "guest_merge_pending", search: "?guestMerge=1" },
])("初回設定とゲスト引き継ぎを優先する: $code", async ({ code, search }) => {
  rememberLinkAttempt(attemptId, profile.profileId, "discord");
  const { router, view } = openSettings(returnPath("linked"));
  await confirm({ ...profile, profileId: null, profileCompleted: false });
  lists()[0]!.respond({ code, profileId: null }, 409);
  await flush();
  expect(router.state.location).toMatchObject({ pathname: "/account/setup", search });
  expect(view.querySelector('main a[href="/account/deletion"]')).toBeNull();
  expect(view.textContent).not.toContain("ログイン方法を追加しました");
  expect(requests.some(({ url }) => url === "/api/account/guest-merge")).toBe(Boolean(search));
});

test("ゲスト引き継ぎのクエリが共存する場合は確認を優先し、取消後も連携復帰にしない", async () => {
  const { router, view } = openSettings(returnPath("linked") + "&guestMerge=1");
  await confirm();
  const merges = () => requests.filter(({ url }) => url === "/api/account/guest-merge");
  merges()[0]!.respond({ pending: { guestName: "ゲスト" } });
  await flush();
  expect(document.body.textContent).toContain("ゲストの記録を引き継ぐ");
  press(document.body, "引き継がずにログインする");
  merges()[1]!.respond(null, 204);
  await flush();
  expect(router.state.location).toMatchObject({ pathname: "/account", search: "" });
  expect(lists()).toHaveLength(0);
  expect(view.textContent).not.toContain("ログイン方法を追加しました");
});

test("セッション確認の障害では本人向け操作を出さず、認証の再試行から一覧を取得する", async () => {
  const { view } = openSettings();
  sessions()[0]!.respond({}, 503);
  await flush();
  expect(view.textContent).toContain("ログイン状態を確認できません");
  expect(lists()).toHaveLength(0);
  press(view.querySelector("main")!, "再試行");
  await confirm();
  await respondList(["google"]);
  expect(view.textContent).toContain("Discord を連携する");
});

test("GETの401は本人確認後に一度だけ再取得し、二度目の失敗は手動再試行を案内する", async () => {
  const { view } = openSettings();
  await confirm();
  lists()[0]!.respond({}, 401);
  await flush();
  await confirm();
  expect(lists()).toHaveLength(2);
  lists()[1]!.respond({}, 401);
  await flush();
  expect(sessions()).toHaveLength(2);
  expect(lists()).toHaveLength(2);
  expect(view.textContent).toContain("ログイン方法を確認できませんでした");
});

test.each([
  { body: { providers: ["discord"] }, status: 200 },
  { body: { providers: ["discord"], profileId: otherProfile.profileId }, status: 200 },
  { body: { code: "guest_merge_pending" }, status: 409 },
])("照合済みの本人を確認できない一覧や409は適用しない: %j", async ({ body, status }) => {
  const { view, router } = openSettings();
  await confirm();
  lists()[0]!.respond(body, status);
  await flush();
  expect(view.textContent).toContain("ログイン方法を確認できませんでした");
  expect(view.textContent).not.toContain("Google を連携する");
  expect(router.state.location.pathname).toBe("/account/settings");
});

test("復帰後のGETで別ウィンドウの本人切替を検知し、旧本人の開始記録を残す", async () => {
  rememberLinkAttempt(attemptId, profile.profileId, "discord");
  const { view } = openSettings(returnPath("cancelled"));
  await confirm();
  expect(new Headers(lists()[0]!.init.headers).get("X-Account-Profile-Id")).toBe(profile.profileId);
  lists()[0]!.respond({}, 401);
  await flush();
  expect(sessions()).toHaveLength(2);
  expect(readLinkAttempt()?.id).toBe(attemptId);
  await confirm(otherProfile);
  expect(new Headers(lists()[1]!.init.headers).get("X-Account-Profile-Id")).toBe(
    otherProfile.profileId,
  );
  await respondList(["discord"]);
  expect(readLinkAttempt()?.id).toBe(attemptId);
  expect(view.textContent).not.toContain("連携をキャンセルしました");
  expect(view.textContent).toContain("Google を連携する");
});

test("別ウィンドウの本人切替を開始APIから検知し、focusなしで一覧を更新してPOSTを再送しない", async () => {
  const { view } = openSettings();
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    await confirm();
    await respondList(["google"]);
    press(view, "Discord を連携する");
    expect(JSON.parse(String(starts()[0]!.init.body))).toEqual({
      provider: "discord",
      profileId: profile.profileId,
    });
    starts()[0]!.respond({}, 401);
    await flush();
    await confirm(otherProfile);
    await respondList(["discord"]);
    expect(starts()).toHaveLength(1);
    expect(assign).not.toHaveBeenCalled();
    expect(view.textContent).toContain("Google を連携する");
  } finally {
    assign.mockRestore();
  }
});

test("公開IDがない登録者は照合不能の一覧から開始できない", async () => {
  const { view } = openSettings();
  await confirm({ ...profile, profileId: null });
  expect(new Headers(lists()[0]!.init.headers).get("X-Account-Profile-Id")).toBe("none");
  lists()[0]!.respond({ providers: ["discord"], profileId: null });
  await flush();
  expect(view.textContent).toContain("ログイン方法を確認できませんでした");
  expect(view.textContent).not.toContain("Google を連携する");
});

test("同じ本人のセッション切替後に古い一覧が到着しても現行の世代で読み込み直す", async () => {
  const { router, view } = openSettings();
  await confirm();
  const previous = lists()[0]!;
  focusWindow();
  sessions().at(-1)!.respond({ user: profile }, 200, { "X-Supporter-Viewer-Ref": "new-session" });
  await flush();
  previous.respond({ code: "guest_merge_pending", profileId: profile.profileId }, 409);
  await flush();
  expect(router.state.location.pathname).toBe("/account/settings");
  expect(lists()).toHaveLength(2);
  await respondList(["discord"]);
  expect(view.textContent).toContain("Google を連携する");
});

test.each([
  { user: null, path: "/login" },
  { user: otherProfile, path: "/account/settings" },
])("focusで認証を検証中に旧POSTが届いてもOAuthへ移らない: $path", async ({ user, path }) => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    const { router, view } = openSettings();
    await confirm();
    await respondList(["google"]);
    press(view, "Discord を連携する");
    focusWindow();
    starts()[0]!.respond({ status: "redirect", url: googleUrl, attemptId });
    await flush();
    expect(assign).not.toHaveBeenCalled();
    await confirm(user);
    expect(router.state.location.pathname).toBe(path);
    if (user) {
      await respondList(["discord"]);
      expect(view.textContent).toContain("Google を連携する");
    }
    expect(readLinkAttempt()).toBeNull();
  } finally {
    assign.mockRestore();
  }
});

test("本人切替後に届いた旧GETの成功は、新しい本人の一覧と通知を上書きしない", async () => {
  rememberLinkAttempt(attemptId, profile.profileId, "discord");
  const { view } = openSettings(returnPath("linked"));
  await confirm();
  const previous = lists()[0]!;
  focusWindow();
  await confirm(otherProfile);
  await respondList(["discord"]);
  previous.respond({ providers: ["google", "discord"], profileId: profile.profileId });
  await flush();
  expect(previous.init.signal?.aborted).toBe(true);
  expect(view.textContent).toContain("Google を連携する");
  expect(view.textContent).not.toContain("ログイン方法を追加しました");
});

test("別タブへ移った開始操作は、元のタブが再表示された直後に応答しても遷移しない", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  const original = Object.getOwnPropertyDescriptor(document, "visibilityState");
  let visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  try {
    const { view } = openSettings();
    await confirm();
    await respondList(["google"]);
    press(view, "Discord を連携する");
    visibility = "hidden";
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    visibility = "visible";
    starts()[0]!.respond({ status: "redirect", url: googleUrl, attemptId });
    await flush();
    expect(starts()[0]!.init.signal?.aborted).toBe(true);
    expect(assign).not.toHaveBeenCalled();
    expect(readLinkAttempt()).toBeNull();
  } finally {
    assign.mockRestore();
    if (original) Object.defineProperty(document, "visibilityState", original);
    else Reflect.deleteProperty(document, "visibilityState");
  }
});

test.each([true, false])(
  "POSTの401ではセッションを確認しても自動で再送しない: %s",
  async (authenticated) => {
    const { view, router } = openSettings();
    await confirm();
    await respondList(["google"]);
    press(view, "Discord を連携する");
    starts()[0]!.respond({}, 401);
    await flush();
    await confirm(authenticated ? profile : null);
    expect(starts()).toHaveLength(1);
    if (authenticated) {
      await respondList(["google"]);
      expect(view.textContent).toContain("連携を開始できませんでした");
    } else {
      expect(router.state.location.pathname).toBe("/login");
      expect(view.textContent).toContain("ログイン状態が失われました");
    }
  },
);

test.each([
  { code: "profile_setup_required", path: "/account/setup", search: "" },
  { code: "guest_merge_pending", path: "/account", search: "?guestMerge=1" },
])(
  "開始時にプロフィールや引き継ぎが必要になった場合も既存の導線に進む: $code",
  async ({ code, path, search }) => {
    const { view, router } = openSettings();
    await confirm();
    await respondList(["google"]);
    press(view, "Discord を連携する");
    starts()[0]!.respond({ code, profileId: profile.profileId }, 409);
    await flush();
    expect(router.state.location).toMatchObject({ pathname: path, search });
    if (code === "profile_setup_required") {
      expect(view.textContent).toContain("ログイン状態を確認しています");
      await confirm({ ...otherProfile, profileCompleted: false });
      expect(view.textContent).toContain("プロフィールを作成");
    }
    expect(starts()).toHaveLength(1);
  },
);

test("マイページへの画面遷移がローダーを待っている間も、古いPOSTからOAuthへ移らない", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    const loader = Promise.withResolvers<null>();
    const { view, router, navigate } = openSettings(
      "/account/settings",
      false,
      () => loader.promise,
    );
    await confirm();
    await respondList(["google"]);
    press(view, "Discord を連携する");
    await navigate("/account");
    expect(router.state.navigation.location?.pathname).toBe("/account");
    starts()[0]!.respond({ status: "redirect", url: googleUrl, attemptId });
    await flush();
    expect(assign).not.toHaveBeenCalled();
    loader.resolve(null);
    await flush();
    expect(router.state.location.pathname).toBe("/account");
    expect(readLinkAttempt()).toBeNull();
  } finally {
    assign.mockRestore();
  }
});

test("ブラウザーで前の設定画面を復元したときは、認証と一覧を更新して次の操作を受け付ける", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    const { view } = openSettings();
    await confirm();
    await respondList(["google"]);
    press(view, "Discord を連携する");
    starts()[0]!.respond({ status: "redirect", url: googleUrl, attemptId });
    await flush();
    act(() => window.dispatchEvent(new Event("pagehide")));
    act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    await confirm();
    await respondList(["google"]);
    press(view, "Discord を連携する");
    expect(starts()).toHaveLength(2);
  } finally {
    assign.mockRestore();
  }
});
