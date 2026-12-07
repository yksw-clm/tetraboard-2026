import { expect, test } from "bun:test";
import { fourShogiRulesPath, gameCatalog } from "@tetraboard/protocol/games";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { readRegistrationReturn } from "../src/features/account/registrationReturn";
import { AppHeader } from "../src/shared/ui/AppHeader";
import { AppNavigation, LastLobbyGameTracker } from "../src/shared/ui/AppNavigation";
import { lastLobbyGame, lastLobbyGameKey } from "../src/shared/lastLobbyGame";
import { HowToPlayPage } from "../src/features/help/HowToPlayPage";
import { profile } from "../test/fixtures/account";
import { AccountLayout } from "../src/features/account/AccountSession";
import { AccountContext } from "../src/features/account/useAccount";
import { guestProfile } from "./guestAccountFixtures";
import { act, flush, render, requests, rerender, wrap } from "./harness";

function renderNavigation(router: ReturnType<typeof createMemoryRouter>) {
  return render(
    <AccountContext.Provider
      value={{ user: null, loading: false, error: null, refresh: async () => {}, update: () => {} }}
    >
      <RouterProvider router={router} />
    </AccountContext.Provider>,
  );
}

test("ヘッダーと下タブは共通の移動先・現在地・直近ゲームを遷移と戻る操作で保つ", async () => {
  lastLobbyGame.sync(null);
  const router = createMemoryRouter([
    {
      element: (
        <>
          <LastLobbyGameTracker />
          <AppHeader homeTo="/" homeLabel="TetraBoard ホーム" />
          <Outlet />
        </>
      ),
      children: [{ path: "*", element: <div /> }],
    },
  ]);
  const view = renderNavigation(router);
  const nav = () => view.querySelector<HTMLElement>('[aria-label="メインナビゲーション"]')!;
  const mobile = () => view.querySelector<HTMLElement>('[aria-label="下部ナビゲーション"]')!;
  try {
    expect(nav().querySelectorAll("a")).toHaveLength(3);
    expect(mobile().querySelectorAll("a")).toHaveLength(4);
    expect(nav().querySelector('a[aria-current="page"]')!.textContent).toBe("ホーム");
    expect(nav().querySelector('a[href="/games/four-reversi"]')).not.toBeNull();
    act(() => void router.navigate("/games/four-shogi"));
    await flush();
    expect(nav().querySelector('a[aria-current="page"]')!.textContent).toBe("四人将棋");
    expect(localStorage.getItem(lastLobbyGameKey)).toBe("four-shogi");
    act(() => mobile().querySelector<HTMLAnchorElement>('a[href="/posts"]')!.click());
    await flush();
    expect(router.state.location.pathname).toBe("/posts");
    expect(nav().querySelector('a[aria-current="page"]')!.textContent).toBe("掲示板");
    expect(mobile().querySelector('a[aria-current="page"]')!.textContent).toBe("掲示板");
    expect(nav().querySelector('a[href="/games/four-shogi"]')).not.toBeNull();
    act(() => void router.navigate("/games/gomoku"));
    await flush();
    act(() => void router.navigate(-1));
    await flush();
    expect(nav().querySelector('a[href="/games/gomoku"]')).not.toBeNull();
    act(() =>
      window.dispatchEvent(
        new window.StorageEvent("storage", { key: lastLobbyGameKey, newValue: "shogi" }),
      ),
    );
    expect(nav().querySelector('a[href="/games/shogi"]')).not.toBeNull();
    act(() =>
      window.dispatchEvent(
        new window.StorageEvent("storage", { key: lastLobbyGameKey, newValue: "broken" }),
      ),
    );
    expect(nav().querySelector('a[href="/games/four-reversi"]')).not.toBeNull();
  } finally {
    router.dispose();
  }
});

test.each([
  [null, fourShogiRulesPath],
  ["gomoku", `${fourShogiRulesPath}/`],
] as const)(
  "ルールを直接開くとPC・モバイルで四人将棋ロビーを案内し、直近ゲームを保存する（保存値 %s）",
  async (storedGame, path) => {
    if (storedGame) localStorage.setItem(lastLobbyGameKey, storedGame);
    lastLobbyGame.sync();
    const router = createMemoryRouter(
      [
        {
          element: (
            <>
              <LastLobbyGameTracker />
              <AppHeader homeTo="/" homeLabel="TetraBoard ホーム" />
              <Outlet />
            </>
          ),
          children: [{ path: "*", element: <div /> }],
        },
      ],
      { initialEntries: [path] },
    );
    const view = renderNavigation(router);
    const lobbyPath = gameCatalog["four-shogi"].lobbyPath;
    try {
      for (const label of ["メインナビゲーション", "下部ナビゲーション"]) {
        const nav = view.querySelector(`nav[aria-label="${label}"]`)!;
        const gameLink = nav.querySelector(`a[href="${lobbyPath}"]`);
        expect(gameLink?.textContent).toBe("四人将棋");
        expect(gameLink?.hasAttribute("aria-current")).toBe(false);
        expect(nav.querySelectorAll('a[href^="/games/"]')).toHaveLength(1);
      }
      expect(localStorage.getItem(lastLobbyGameKey)).toBe("four-shogi");
      act(() => lastLobbyGame.sync("gomoku"));
      expect(view.querySelectorAll(`nav a[href="${lobbyPath}"]`)).toHaveLength(2);
      act(() => lastLobbyGame.sync());
      await act(async () => router.navigate("/posts"));
      expect(view.querySelector('nav a[aria-current="page"]')?.textContent).toBe("掲示板");
      expect(view.querySelectorAll(`nav a[href="${lobbyPath}"]`)).toHaveLength(2);
      expect(localStorage.getItem(lastLobbyGameKey)).toBe("four-shogi");
    } finally {
      router.dispose();
    }
  },
);

test("下タブのアカウントは登録者・ゲスト・設定前・未認証で既存の入口へ進む", async () => {
  for (const [user, to] of [
    [profile, "/account"],
    [guestProfile(), "/account"],
    [{ ...profile, profileCompleted: false }, "/account/setup"],
    [null, "/login"],
  ] as const) {
    const view = render(wrap(user, "/games/shogi")(<AppNavigation mobile />));
    const link = [...view.querySelectorAll<HTMLAnchorElement>("a")].find(
      (item) => item.textContent === "アカウント",
    )!;
    expect(link.getAttribute("href")).toBe(to);
    if (!user) {
      act(() => link.click());
      await flush();
      expect(readRegistrationReturn()?.path).toBe("/games/shogi");
    }
  }
});

test("下タブは未認証・画像なしの登録者・ゲストに仮アイコンを表示する", () => {
  const images: HTMLImageElement[] = [];
  const NativeImage = window.Image;
  window.Image = class extends NativeImage {
    constructor(width?: number, height?: number) {
      super(width, height);
      images.push(this);
    }
  };
  try {
    for (const user of [null, profile, guestProfile()]) {
      const view = render(wrap(user)(<AppNavigation mobile />));
      const link = [...view.querySelectorAll<HTMLAnchorElement>("a")].find(
        (item) => item.textContent === "アカウント",
      )!;
      expect(link.querySelector("img")).toBeNull();
      expect(link.querySelector("svg")).not.toBeNull();
      expect(link.getAttribute("href")).toBe(user ? "/account" : "/login");
    }
    expect(images).toHaveLength(0);
  } finally {
    window.Image = NativeImage;
  }
});

test("下タブの本人画像は画像変更とアカウント切替に追従し、ラベル・現在地・PCを保つ", async () => {
  const images: HTMLImageElement[] = [];
  const NativeImage = window.Image;
  window.Image = class extends NativeImage {
    constructor(width?: number, height?: number) {
      super(width, height);
      images.push(this);
    }
  };
  const navigation = (
    <>
      <AppNavigation />
      <AppNavigation mobile />
    </>
  );
  const first = { ...profile, avatarUrl: "/api/avatars/first-image" };
  const changed = { ...first, avatarUrl: "/api/avatars/changed-image" };
  const other = { ...first, username: "another_member", avatarUrl: "/api/avatars/other-image" };
  try {
    const view = render(wrap(first, "/account")(navigation));
    const accountLink = () =>
      view.querySelector<HTMLAnchorElement>(
        '[aria-label="下部ナビゲーション"] a[href="/account"]',
      )!;
    const originalLink = accountLink();
    let previousUrl: string | undefined;
    for (const user of [
      first,
      changed,
      other,
      { ...guestProfile(), avatarUrl: "/api/avatars/guest-image" },
    ]) {
      rerender(view, wrap(user, "/account")(navigation));
      if (previousUrl) expect(accountLink().querySelector(`img[src="${previousUrl}"]`)).toBeNull();
      const pending = images.at(-1)!;
      expect(pending.src).toBe(new URL(user.avatarUrl, window.location.href).href);
      Object.defineProperties(pending, {
        complete: { value: true },
        naturalWidth: { value: 32 },
      });
      act(() => pending.dispatchEvent(new Event("load")));
      await flush();
      const image = accountLink().querySelector("img")!;
      expect(image.getAttribute("src")).toBe(user.avatarUrl);
      expect(image.getAttribute("alt")).toBe("");
      expect(accountLink()).toBe(originalLink);
      expect(accountLink().textContent).toBe("アカウント");
      expect(accountLink().getAttribute("aria-current")).toBe("page");
      expect(
        view.querySelector('[aria-label="メインナビゲーション"] img[src^="/api/avatars/"]'),
      ).toBeNull();
      previousUrl = user.avatarUrl;
    }
    for (const user of [guestProfile(), null, profile]) {
      const count = images.length;
      rerender(view, wrap(user, "/account")(navigation));
      const link = view.querySelector<HTMLAnchorElement>(
        '[aria-label="下部ナビゲーション"] a:last-child',
      )!;
      expect(link.querySelector("img")).toBeNull();
      expect(link.querySelector("svg")).not.toBeNull();
      expect(link.textContent).toBe("アカウント");
      expect(link.getAttribute("aria-current")).toBe("page");
      expect(link.getAttribute("href")).toBe(user ? "/account" : "/login");
      expect(images).toHaveLength(count);
    }
  } finally {
    window.Image = NativeImage;
  }
});

test("対局・観戦・公開棋譜・本人棋譜では固定下タブを表示しない", () => {
  for (const path of [
    "/rooms/12345",
    "/rooms/12345?watch=1",
    "/matches/example",
    "/account/matches/example",
  ]) {
    const view = render(wrap(null, path)(<AppNavigation mobile />));
    expect(view.querySelector("nav")).toBeNull();
  }
});

test("遊び方ページは末尾スラッシュ付きで読め、共通ナビから掲示板へ進める", () => {
  const view = render(wrap(null, "/how-to-play/")(<HowToPlayPage />));
  expect(view.querySelector('main[aria-label="遊び方"] h1')!.textContent).toBe(
    "TetraBoardの使い方",
  );
  expect(view.querySelector('[aria-label="下部ナビゲーション"]')).not.toBeNull();
  for (const label of ["メインナビゲーション", "下部ナビゲーション"]) {
    const nav = view.querySelector(`[aria-label="${label}"]`)!;
    expect(nav.querySelector('a[href="/posts"]')?.textContent).toBe("掲示板");
    expect(nav.querySelector('a[href="/how-to-play"], a[aria-current="page"]')).toBeNull();
  }
});

test("末尾スラッシュ付きの遊び方もプロフィール未設定のまま閲覧できる", async () => {
  const router = createMemoryRouter(
    [
      {
        element: <AccountLayout />,
        children: [
          { path: "/how-to-play", element: <HowToPlayPage /> },
          { path: "/account/setup", element: <p>初回プロフィール設定</p> },
        ],
      },
    ],
    { initialEntries: ["/how-to-play/"] },
  );
  const view = render(<RouterProvider router={router} />);
  try {
    requests
      .find((request) => request.url === "/api/account/session")!
      .respond({ user: { ...profile, profileCompleted: false } });
    await flush();
    expect(router.state.location.pathname).toBe("/how-to-play/");
    expect(view.querySelector('main[aria-label="遊び方"]')).not.toBeNull();
    expect(view.textContent).not.toContain("初回プロフィール設定");
  } finally {
    router.dispose();
  }
});
