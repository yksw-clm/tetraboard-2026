import { expect, test } from "bun:test";
import { useState } from "react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { ratedMatchmakingGameIds, type AccountProfile } from "@tetraboard/protocol";
import type { LobbyGameRatings } from "@tetraboard/protocol/general-lobby";
import { AccountContext } from "../src/features/account/useAccount";
import { AccountLayout } from "../src/features/account/AccountSession";
import { GeneralLobbyPage } from "../src/features/lobby/GeneralLobbyPage";
import { profile } from "../test/fixtures/account";
import { guestProfile } from "./guestAccountFixtures";
import {
  focusAfterSessionInterval,
  act,
  clock,
  flush,
  press,
  render,
  requests,
  wrap,
} from "./harness";

const user = { ...profile, profileId: "11111111-1111-4111-8111-111111111111" };
const path = "/api/lobby/game-ratings";
const latest = () => requests.filter(({ url }) => url === path).at(-1)!;
function result(account: AccountProfile | null = user): LobbyGameRatings {
  return {
    viewer:
      account && !account.isGuest
        ? { profileId: account.profileId ?? null, username: account.username }
        : null,
    games: {
      shogi: { enabled: true, summary: { status: "rated", rating: 1542 } },
      reversi: { enabled: false, summary: { status: "rated", rating: 1723 } },
      "four-reversi": { enabled: true, summary: { status: "placement", games: 2 } },
      "four-shogi": { enabled: true, summary: { status: "placement", games: 0 } },
    },
  };
}
const section = (view: HTMLElement) =>
  view.querySelector<HTMLElement>('section[aria-labelledby="game-list-title"]')!;
const card = (view: HTMLElement, game: string) =>
  section(view).querySelector(`a[href="/games/${game}"]`)!;
function visibility(value: string) {
  Object.defineProperty(document, "visibilityState", { configurable: true, value });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}

test("総合ロビーはゲーム名、本人レート、受付状態の順に表示する", async () => {
  visibility("visible");
  const view = render(wrap(user)(<GeneralLobbyPage />));
  clock.advance(0);
  expect(latest().init.cache).toBe("no-store");
  const notices = section(view).querySelectorAll('[role="status"]');
  expect(notices).toHaveLength(1);
  expect(notices[0].textContent).toContain("レート情報を読み込んでいます");
  for (const game of ratedMatchmakingGameIds) {
    expect(card(view, game).textContent).toContain("受付確認中");
    expect(card(view, game).querySelectorAll('span[aria-hidden="true"]')).toHaveLength(1);
  }
  latest().respond(result());
  await flush();
  for (const [game, name, rating] of [
    ["shogi", "将棋", 1542],
    ["reversi", "リバーシ（オセロ）", 1723],
  ] as const) {
    const link = card(view, game);
    expect(link.textContent).toMatch(new RegExp(`${name}.*現在のレート ${rating}.*レート戦`, "s"));
    const icons = link.querySelectorAll("svg");
    expect(icons).toHaveLength(1);
    expect(icons[0].getAttribute("aria-hidden")).toBe("true");
    expect(icons[0].parentElement?.textContent).toBe(`現在のレート ${rating}`);
  }
  expect(card(view, "reversi").textContent).toContain("受付停止中");
  expect(card(view, "four-reversi").textContent).toContain("認定中 2/5局レート戦");
  expect(card(view, "four-shogi").textContent).toContain("認定前 0/5局レート戦");
  expect(card(view, "four-reversi").querySelectorAll("svg")).toHaveLength(0);
  expect(card(view, "four-shogi").querySelectorAll("svg")).toHaveLength(0);
  expect(card(view, "gomoku").textContent).toBe("五目並べ");
  expect(card(view, "four-gomoku").textContent).toBe("四人五目並べ");
  clock.advance(30000);
  expect(requests.filter(({ url }) => url === path)).toHaveLength(1);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(localStorage.getItem("tetraboard:rated-launch:seen")).toBeNull();
  visibility("hidden");
  visibility("visible");
  expect(requests.filter(({ url }) => url === path)).toHaveLength(1);
  clock.advance(30000);
  visibility("hidden");
  visibility("visible");
  expect(requests.filter(({ url }) => url === path)).toHaveLength(2);
  expect(card(view, "shogi").textContent).toContain("1542");
  expect(section(view).textContent).not.toContain("レート情報を読み込んでいます");
  const refreshed = result();
  refreshed.games.shogi.summary = { status: "rated", rating: 1558 };
  refreshed.games["four-shogi"].summary = { status: "rated", rating: 1634 };
  latest().respond(refreshed);
  await flush();
  expect(card(view, "shogi").textContent).toContain("1558");
  expect(card(view, "four-shogi").textContent).toContain("現在のレート 1634");
});

test.each([null, guestProfile()])(
  "未ログイン・ゲストにも対応マークとログイン案内を表示する（%s）",
  async (account) => {
    visibility("visible");
    const view = render(wrap(account)(<GeneralLobbyPage />));
    clock.advance(0);
    const response = result(account);
    for (const game of ratedMatchmakingGameIds) response.games[game].summary = null;
    latest().respond(response);
    await flush();
    expect(section(view).querySelectorAll('a[href="/login"]')).toHaveLength(1);
    expect(card(view, "shogi").textContent).toContain("レート戦");
    expect(card(view, "reversi").textContent).toContain("受付停止中");
    expect(section(view).querySelectorAll('a[href^="/games/"] svg')).toHaveLength(0);
    expect(section(view).textContent).not.toContain("認定前");
    expect(section(view).textContent).not.toContain("1542");
  },
);

test("レートの復帰更新は60秒まで待ち、失敗しても以前の表示を保ち、ログアウトで外す", async () => {
  visibility("visible");
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const ratings = () => requests.filter(({ url }) => url === path);
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/" element={<GeneralLobbyPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user });
  await flush();
  clock.advance(0);
  latest().respond(result());
  await flush();
  expect(card(view, "shogi").textContent).toContain("1542");

  clock.elapseWallTime(59_999);
  act(() => window.dispatchEvent(new Event("focus")));
  expect(sessions()).toHaveLength(1);
  expect(ratings()).toHaveLength(1);
  clock.elapseWallTime(1);
  act(() => window.dispatchEvent(new Event("focus")));
  expect(ratings()).toHaveLength(2);
  expect(view.textContent).not.toContain("確認中…");
  expect(card(view, "shogi").textContent).toContain("1542");
  sessions()[1]!.respond({ user });
  ratings()[1]!.respond({}, 503);
  await flush();
  clock.advance(0);
  expect(ratings()).toHaveLength(2);
  expect(card(view, "shogi").textContent).toContain("1542");
  expect(section(view).textContent).not.toContain("取得できませんでした");

  focusAfterSessionInterval();
  const stale = latest();
  sessions()[2]!.respond({ user: null });
  await flush();
  clock.advance(0);
  expect(ratings()).toHaveLength(4);
  stale.respond(result());
  await flush();
  expect(card(view, "shogi").textContent).not.toContain("1542");
  expect(view.textContent).toContain("登録・ログイン");
});

test("取得失敗を認定前や受付停止にせず、再取得でゲーム別の失敗からも回復する", async () => {
  visibility("visible");
  const view = render(wrap(user)(<GeneralLobbyPage />));
  clock.advance(0);
  latest().respond({ message: "失敗" }, 503);
  await flush();
  expect(card(view, "shogi").textContent).toContain("取得できませんでした");
  expect(card(view, "shogi").textContent).toContain("受付状況不明");
  expect(card(view, "shogi").textContent).not.toContain("認定前");
  press(section(view), "レート情報を再取得");
  const partial = result();
  partial.games.reversi.summary = { status: "error" };
  latest().respond(partial);
  await flush();
  expect(card(view, "shogi").textContent).toContain("1542");
  expect(card(view, "reversi").textContent).toContain("取得できませんでした");
  expect(card(view, "reversi").textContent).toContain("受付停止中");
  expect(card(view, "reversi").querySelectorAll("svg")).toHaveLength(0);
  press(section(view), "レート情報を再取得");
  latest().respond(result());
  await flush();
  expect(card(view, "reversi").textContent).toContain("1723");
  expect(section(view).textContent).not.toContain("再取得");
});

test("アカウント切替では直前のレートと遅れて返った応答を表示しない", async () => {
  visibility("visible");
  const other = { ...user, username: "another", profileId: "22222222-2222-4222-8222-222222222222" };
  function Page() {
    const [account, setAccount] = useState<AccountProfile>(user);
    return (
      <MemoryRouter>
        <AccountContext.Provider
          value={{
            user: account,
            loading: false,
            error: null,
            refresh: async () => {},
            update: () => {},
          }}
        >
          <button onClick={() => setAccount(other)}>アカウント切替</button>
          <GeneralLobbyPage />
        </AccountContext.Provider>
      </MemoryRouter>
    );
  }
  const view = render(<Page />);
  clock.advance(0);
  latest().respond(result());
  await flush();
  clock.elapseWallTime(60_000);
  visibility("hidden");
  visibility("visible");
  const stale = latest();
  press(view, "アカウント切替");
  expect(section(view).textContent).not.toContain("1542");
  clock.advance(0);
  stale.respond(result());
  await flush();
  expect(section(view).textContent).not.toContain("1542");
  const fresh = result(other);
  fresh.games.shogi.summary = { status: "rated", rating: 1800 };
  latest().respond(fresh);
  await flush();
  expect(card(view, "shogi").textContent).toContain("1800");
});

test("同じタブで総合ロビーに戻ると、前のレートを先に出して裏で取り直す", async () => {
  visibility("visible");
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route
            path="/"
            element={
              <>
                <Link to="/outside">別画面</Link>
                <GeneralLobbyPage />
              </>
            }
          />
          <Route path="/outside" element={<Link to="/">総合ロビーに戻る</Link>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  requests.find(({ url }) => url === "/api/account/session")!.respond({ user });
  await flush();
  clock.advance(0);
  latest().respond(result());
  await flush();
  act(() => view.querySelector<HTMLAnchorElement>('a[href="/outside"]')!.click());
  act(() => view.querySelector<HTMLAnchorElement>('a[href="/"]')!.click());
  expect(card(view, "shogi").textContent).toContain("1542");
  expect(section(view).textContent).not.toContain("レート情報を読み込んでいます");
  clock.advance(0);
  expect(requests.filter(({ url }) => url === path)).toHaveLength(2);
  const pending = latest();
  act(() => view.querySelector<HTMLAnchorElement>('a[href="/outside"]')!.click());
  act(() => view.querySelector<HTMLAnchorElement>('a[href="/"]')!.click());
  clock.advance(0);
  expect(latest()).toBe(pending);
  const refreshed = result();
  refreshed.games.shogi.summary = { status: "rated", rating: 1558 };
  latest().respond(refreshed);
  await flush();
  expect(card(view, "shogi").textContent).toContain("1558");
});
