// eslint-disable react/globals -- Test probes expose hook values to assertions.
import { expect, spyOn, test } from "bun:test";
import {
  createMemoryRouter,
  MemoryRouter,
  RouterProvider,
  Routes,
  Route,
  useLocation,
} from "react-router";
import { AccountLayout } from "../src/features/account/AccountSession";
import { RegistrationCompletion } from "../src/features/account/RegistrationCompletion";
import { useAccount } from "../src/features/account/useAccount";
import {
  saveRegistrationReturn,
  readRegistrationReturn,
} from "../src/features/account/registrationReturn";
import { profile } from "../test/fixtures/account";
import { AccountMenu } from "../src/features/account/AccountMenu";
import {
  saveSupporterCheckoutReturn,
  saveSupporterSetupReturn,
} from "../src/features/account/supporterCheckoutReturn";
import { act, clock, flush, render, requests, wrap, rerender } from "./harness";

test("focusで認証を再確認し、失敗時にアカウントをゲストへ降格せず、遅い旧応答を破棄", async () => {
  const sessions = () => requests.filter((request) => request.url === "/api/account/session");
  let account!: ReturnType<typeof useAccount>;
  function Probe() {
    account = useAccount();
    return <span>{account.user?.name ?? "guest"}</span>;
  }
  render(
    <MemoryRouter initialEntries={["/games/four-reversi"]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="*" element={<Probe />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  expect(account.loading).toBe(true);
  sessions()[0]!.respond({ user: profile });
  await flush();
  expect(account.user).toEqual(profile);
  act(() => window.dispatchEvent(new Event("focus")));
  sessions()[1]!.respond({}, 503);
  await flush();
  expect(account.user).toEqual(profile);
  expect(account.error).toBeNull();
  act(() => window.dispatchEvent(new Event("focus")));
  act(() => window.dispatchEvent(new Event("focus")));
  sessions()[3]!.respond({ user: null });
  await flush();
  sessions()[2]!.respond({ user: profile });
  await flush();
  expect(account.user).toBeNull();
  expect(account.error).toBeNull();
});

test("フォーカスでは本人と世代を維持し、プロフィールだけの変更とセッションの切替を区別する", async () => {
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const user = {
    ...profile,
    profileId: "11111111-1111-4111-8111-111111111111",
    favoriteGames: ["shogi"],
  };
  const headers = { "X-Supporter-Viewer-Ref": "first-session" };
  let account!: ReturnType<typeof useAccount>;
  function Probe() {
    account = useAccount();
    return <AccountMenu />;
  }
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="*" element={<Probe />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user }, 200, headers);
  await flush();
  const initial = account;
  const focus = () => act(() => window.dispatchEvent(new Event("focus")));
  focus();
  const same = account.waitForSession!(initial.generation);
  expect(account.revalidating).toBe(true);
  expect(account.loading).toBe(false);
  expect(account.sessionViewerRef).toBe(initial.sessionViewerRef);
  expect(account.supporterSession).toBe(initial.supporterSession);
  expect(view.textContent).not.toContain("確認中…");
  sessions()[1]!.respond({ user }, 200, headers);
  await flush();
  expect(await same).toBe(true);
  expect(account.revalidating).toBe(false);
  expect(account.user).toBe(initial.user);
  expect(account.generation).toBe(initial.generation);

  focus();
  const timedOut = account.waitForSession!(initial.generation);
  clock.advance(10_000);
  await flush();
  expect(await timedOut).toBe(false);
  expect(sessions()[2]!.init.signal?.aborted).toBe(true);
  expect(account.user).toBe(initial.user);
  expect(account.generation).toBe(initial.generation);
  expect(view.textContent).not.toContain("再試行");

  focus();
  sessions()[3]!.respond({ user: { ...user, name: "変更した名前" } }, 200, headers);
  await flush();
  expect(account.user?.name).toBe("変更した名前");
  expect(account.generation).toBe(initial.generation);

  focus();
  const changed = account.waitForSession!(account.generation);
  sessions()[4]!.respond({ user }, 200, { "X-Supporter-Viewer-Ref": "next-session" });
  await flush();
  expect(await changed).toBe(false);
  expect(account.generation).not.toBe(initial.generation);
  expect(account.sessionViewerRef).toBe("next-session");
  expect(account.supporterSession).not.toBe(initial.supporterSession);
});

test.each([false, true])(
  "別画面で接続が戻った場合はマイページで中止した本人確認だけを再開する（中止=%s）",
  async (interrupted) => {
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    function SessionStatus() {
      const { loading, user } = useAccount();
      return <p>{loading ? "本人確認中" : user?.name}</p>;
    }
    const router = createMemoryRouter(
      [
        {
          element: <AccountLayout />,
          children: [
            { path: "/account", element: <SessionStatus /> },
            { path: "/users/:handle", element: <SessionStatus /> },
          ],
        },
      ],
      { initialEntries: ["/account"] },
    );
    const view = render(<RouterProvider router={router} />);
    sessions()[0]!.respond({ user: profile });
    await flush();
    if (interrupted) act(() => window.dispatchEvent(new Event("focus")));
    act(() => window.dispatchEvent(new Event("offline")));
    if (interrupted) expect(sessions()[1]!.init.signal?.aborted).toBe(true);

    await act(async () => {
      await router.navigate("/users/@public_player");
    });
    act(() => window.dispatchEvent(new Event("online")));
    if (interrupted) {
      expect(sessions()).toHaveLength(3);
      expect(view.textContent).toContain("本人確認中");
      sessions()[2]!.respond({ user: profile });
      await flush();
    } else {
      expect(sessions()).toHaveLength(1);
    }
    expect(view.textContent).not.toContain("本人確認中");
    expect(view.textContent).toContain(profile.name);
  },
);

test("ログアウト中はセッション参照を外し、失敗したら本人確認から取り直す", async () => {
  const sessions = () => requests.filter((request) => request.url === "/api/account/session");
  let account!: ReturnType<typeof useAccount>;
  function Probe() {
    account = useAccount();
    return <AccountMenu />;
  }
  const view = render(
    <MemoryRouter initialEntries={["/games/four-reversi"]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="*" element={<Probe />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user: profile }, 200, {
    "X-Supporter-Viewer-Ref": "abcdefghijklmnopqrstuv",
  });
  await flush();
  expect(account.sessionViewerRef).toBe("abcdefghijklmnopqrstuv");
  act(() => view.querySelector<HTMLButtonElement>('[aria-label$="のアカウントメニュー"]')!.click());
  await flush();
  act(() =>
    document.querySelector<HTMLElement>('[role="menuitem"][aria-label="ログアウト"]')!.click(),
  );
  await flush();
  const signOut = requests.find((request) => request.url === "/api/auth/sign-out")!;
  expect(account.sessionViewerRef).toBeUndefined();
  expect(account.isConfirmedSession?.(account.user)).toBe(false);
  act(() => window.dispatchEvent(new Event("focus")));
  expect(sessions()).toHaveLength(1);
  signOut.respond({}, 503);
  await flush();
  expect(account.sessionViewerRef).toBeUndefined();
  sessions()[1]!.respond({ user: profile }, 200, {
    "X-Supporter-Viewer-Ref": "ABCDEFGHIJKLMNOPQRSTUV",
  });
  await flush();
  expect(account.sessionViewerRef).toBe("ABCDEFGHIJKLMNOPQRSTUV");
  expect(account.isConfirmedSession?.(account.user)).toBe(true);
});

test("アカウントメニューはプロフィール・マイページとログアウトを扱い、失敗後再試行できる", async () => {
  function Path() {
    const location = useLocation();
    return (
      <p data-testid="current-path" data-state={JSON.stringify(location.state)}>
        {location.pathname}
      </p>
    );
  }
  const view = render(
    wrap(profile)(
      <>
        <AccountMenu />
        <Path />
      </>,
    ),
  );
  expect(view.textContent).toContain(profile.username!);
  const open = () =>
    act(() =>
      view.querySelector<HTMLButtonElement>('[aria-label$="のアカウントメニュー"]')!.click(),
    );
  const choose = (text: string) =>
    act(() =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find((item) => item.textContent?.includes(text))!
        .click(),
    );
  open();
  await flush();
  expect(document.querySelector('[role="menu"]')!.textContent).toContain("マイページ");
  choose("マイページ");
  await flush();
  expect(view.querySelector('[data-testid="current-path"]')!.textContent).toBe("/account");
  expect(view.querySelector('[data-testid="current-path"]')!.getAttribute("data-state")).toBe(
    "null",
  );
  open();
  await flush();
  choose("ログアウト");
  await flush();
  expect(requests.at(-1)!.url).toBe("/api/auth/sign-out");
  const pendingLogout = document.querySelector<HTMLElement>(
    '[role="menuitem"][aria-label="ログアウト"]',
  )!;
  expect(pendingLogout.querySelector('[data-slot="pending-spinner"]')).not.toBeNull();
  expect(view.querySelector('[data-slot="pending-spinner"]')).toBeNull();
  const requestCount = requests.length;
  choose("ログアウト");
  expect(requests.length).toBe(requestCount);
  expect(
    view.querySelector<HTMLButtonElement>('[aria-label$="のアカウントメニュー"]')!.disabled,
  ).toBe(true);
  requests.at(-1)!.respond({}, 503);
  await flush();
  expect(view.querySelector('[role="alert"]')).not.toBeNull();
  expect(pendingLogout.querySelector('[data-slot="pending-spinner"]')).toBeNull();
  const replace = spyOn(window.location, "replace").mockImplementation(() => {});
  try {
    saveRegistrationReturn({ path: "/games/four-shogi" }, false);
    saveSupporterCheckoutReturn("profile-a", "abcdefghijklmnopqrstuv");
    saveSupporterSetupReturn("abcdefghijklmnopqrstuv");
    choose("ログアウト");
    requests.at(-1)!.respond({}, 200);
    await flush();
    expect(readRegistrationReturn()).toBeNull();
    expect(sessionStorage.getItem("tetraboard:supporter-checkout")).toBeNull();
    expect(sessionStorage.getItem("tetraboard:supporter-setup-return")).toBeNull();
    expect(replace).toHaveBeenCalledWith("/games/four-reversi");
  } finally {
    replace.mockRestore();
  }
  rerender(view, null);
  const guest = render(wrap(null, "/games/four-shogi")(<AccountMenu />));
  act(() => guest.querySelector<HTMLAnchorElement>('a[href="/login"]')!.click());
  expect(readRegistrationReturn()?.path).toBe("/games/four-shogi");
});

test("ロビーのアカウントメニューでも初回設定への遷移にはゲーム選択を追加しない", async () => {
  function Path() {
    const location = useLocation();
    return (
      <p data-testid="current-path" data-state={JSON.stringify(location.state)}>
        {location.pathname}
      </p>
    );
  }
  const view = render(
    wrap(
      { ...profile, profileCompleted: false },
      "/games/four-shogi",
    )(
      <>
        <AccountMenu lobbyGame="four-shogi" />
        <Path />
      </>,
    ),
  );
  act(() => view.querySelector<HTMLButtonElement>('[aria-label$="のアカウントメニュー"]')!.click());
  await flush();
  act(() =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((item) => item.textContent?.includes("マイページ"))!
      .click(),
  );
  await flush();
  expect(view.querySelector('[data-testid="current-path"]')!.textContent).toBe("/account/setup");
  expect(view.querySelector('[data-testid="current-path"]')!.getAttribute("data-state")).toBe(
    "null",
  );
});

test("未完了プロフィールは初回設定へ誘導し、受付・公開棋譜・公開プレイヤーページは妨げない", async () => {
  for (const path of [
    "/games/four-shogi",
    "/feedback",
    "/matches/example",
    "/tournaments/1",
    "/players/example",
    "/users/@public_player",
  ]) {
    let location!: ReturnType<typeof useLocation>;
    function Probe() {
      location = useLocation();
      return <p>{location.pathname}</p>;
    }
    const view = render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route path="*" element={<Probe />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    requests
      .at(-1)!
      .respond({ user: { ...profile, name: "", username: null, profileCompleted: false } });
    await flush();
    expect(location.pathname).toBe(path === "/games/four-shogi" ? "/account/setup" : path);
    rerender(view, null);
  }
});
test("OAuth完了は一度だけ復帰情報を消費し、ゲスト参加資格を変更せず自動参加しない", () => {
  sessionStorage.setItem("tetraboard:room:12345:membership", "a".repeat(64));
  const destination = {
    path: "/games/four-shogi",
    entry: { intent: "create" as const, name: "ゲスト", roomCode: "", mode: "singles" as const },
  };
  saveRegistrationReturn(destination, true);
  let location!: ReturnType<typeof useLocation>;
  function Probe() {
    location = useLocation();
    return null;
  }
  render(
    <MemoryRouter initialEntries={["/account"]}>
      <RegistrationCompletion enabled>
        <Probe />
      </RegistrationCompletion>
      <Probe />
    </MemoryRouter>,
  );
  expect(location.pathname).toBe(destination.path);
  expect(location.state.registrationReturn.entry).toEqual(destination.entry);
  expect(readRegistrationReturn()).toBeNull();
  expect(sessionStorage.getItem("tetraboard:room:12345:membership")).toBe("a".repeat(64));
  expect(requests).toHaveLength(0);
});

test.each(["shogi", "reversi", "four-shogi", "four-reversi"])(
  "プロフィール設定完了まで復帰先を保持し、同じレート戦ダイアログへ戻る %s",
  (game) => {
    const path = `/games/${game}?matchmaking=1`;
    saveRegistrationReturn({ path }, true);
    let location!: ReturnType<typeof useLocation>;
    function Probe() {
      location = useLocation();
      return null;
    }
    function Page({ completed }: { completed: boolean }) {
      return (
        <MemoryRouter initialEntries={["/account/setup"]}>
          <RegistrationCompletion enabled={completed}>
            <Probe />
          </RegistrationCompletion>
          <Probe />
        </MemoryRouter>
      );
    }
    const view = render(<Page completed={false} />);
    expect(location.pathname).toBe("/account/setup");
    expect(readRegistrationReturn()?.path).toBe(path);
    rerender(view, <Page completed />);
    expect(location.pathname + location.search).toBe(path);
    expect(location.state?.matchmakingRejoin).not.toBe(true);
    expect(readRegistrationReturn()).toBeNull();
    rerender(view, <Page completed />);
    expect(location.pathname + location.search).toBe(path);
    expect(requests).toHaveLength(0);
  },
);

test("退会による接続失効の通知で本人を再確認し、古いプロフィール取得を破棄する", async () => {
  let account!: ReturnType<typeof useAccount>;
  function Probe() {
    account = useAccount();
    return <span>{account.user?.name ?? "guest"}</span>;
  }
  render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="*" element={<Probe />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  const sessions = () => requests.filter((r) => r.url === "/api/account/session");
  sessions()[0].respond({ user: profile });
  await flush();
  act(() => window.dispatchEvent(new Event("focus")));
  const stale = sessions().at(-1)!;
  act(() => window.dispatchEvent(new Event("tetraboard-account-privacy-check")));
  sessions().at(-1)!.respond({ user: null });
  await flush();
  expect(account.user).toBeNull();
  stale.respond({ user: profile });
  await flush();
  expect(account.user).toBeNull();
});
