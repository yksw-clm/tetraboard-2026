import { expect, test } from "bun:test";
import { Link } from "react-router";
import { Profiler } from "react";
import type { TournamentPublic, TournamentSettings } from "@tetraboard/protocol";
import { ActiveTournamentProvider } from "../src/features/tournaments/ActiveTournamentProvider";
import { ActiveTournamentsContext } from "../src/features/tournaments/useActiveTournaments";
import { LazyTournamentLobbyBand } from "../src/features/tournaments/LazyTournamentLobbyBand";
import { AppHeader } from "../src/shared/ui/AppHeader";
import { GeneralLobbyPage } from "../src/features/lobby/GeneralLobbyPage";
import { resetFunnelEventsForTest } from "../src/shared/funnelEvents";
import { profile } from "../test/fixtures/account";
import { act, clock, flush, render, requests, wrap } from "./harness";

function tournament(id = 1, now = Date.now(), ends = 120000): TournamentPublic {
  return {
    id,
    name: `四人将棋大会${id}`,
    description: "",
    rulesDescription: "",
    status: "active",
    startsAtMs: now - 1000,
    endsAtMs: now + ends,
    entryCount: 10,
    waitingCount: 0,
    playingCount: 0,
    pendingCount: 0,
    completedCount: 0,
    ruleVersion: 1,
    finalizedAtMs: null,
  };
}
function page(entry = "/") {
  return render(
    wrap(
      null,
      entry,
    )(
      <ActiveTournamentProvider>
        <AppHeader homeTo="/" homeLabel="ホーム" />
        <LazyTournamentLobbyBand />
        <Link to="/rooms/12345">対局画面へ</Link>
      </ActiveTournamentProvider>,
    ),
  );
}
const loads = () => requests.filter((request) => request.url.includes("/api/tournaments/lobby?"));

test("ヘッダーの大会リンクは大会ページの移動制御を通し、修飾クリックを妨げない", () => {
  const navigations: string[] = [];
  const view = render(
    wrap(
      null,
      "/tournaments/1",
    )(
      <ActiveTournamentsContext value={{ tournaments: [tournament(2)], serverNowMs: Date.now() }}>
        <AppHeader homeTo="/" homeLabel="ホーム" onNavigate={(to) => navigations.push(to)} />
      </ActiveTournamentsContext>,
    ),
  );
  const link = view.querySelector<HTMLAnchorElement>('header a[href="/tournaments/2"]')!;
  act(() => link.click());
  expect(navigations).toEqual(["/tournaments/2"]);
  act(() =>
    link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true })),
  );
  expect(navigations).toEqual(["/tournaments/2"]);
});
async function respond(current: TournamentPublic[], serverTimeMs = Date.now()) {
  loads().at(-1)!.respond({ current, upcoming: [], serverTimeMs });
  await flush();
}

test("ホームでは説明文とゲーム一覧の間に案内を置き、ヘッダーと取得を共用する", async () => {
  await import("../src/features/tournaments/TournamentLobbyBand");
  const view = render(
    wrap()(
      <ActiveTournamentProvider>
        <GeneralLobbyPage />
      </ActiveTournamentProvider>,
    ),
  );
  clock.advance(0);
  await respond([tournament()]);
  expect(loads()).toHaveLength(1);
  const main = view.querySelector("main")!;
  const notice = main.querySelector('[aria-label="開催中の大会"]')!;
  expect(notice.previousElementSibling!.textContent).toContain("オンラインボードゲームサイト");
  expect(notice.nextElementSibling!.getAttribute("aria-labelledby")).toBe("game-list-title");
  const headerLink = view.querySelector('header a[href="/tournaments/1"]')!;
  expect(headerLink.textContent).toBe("大会開催中");
  expect(headerLink.nextElementSibling?.textContent).toContain("登録・ログイン");
  expect(notice.textContent).toContain("四人将棋大会1");
  expect(notice.textContent).toContain("残り 2分 · 10人が参加中");
  expect(notice.querySelector('a[href="/tournaments/1"]')?.textContent).toBe("ゲストでエントリー");
});

test("サーバー時刻で開催中を判定し、帯はゲームごとに1件、ヘッダーは従来の件数を示す", async () => {
  const view = page();
  clock.advance(0);
  const server = Date.now() - 86400000;
  await respond(
    [
      tournament(1, server),
      tournament(2, server),
      { ...tournament(3, server), status: "settling" },
      { ...tournament(4, server), startsAtMs: server + 1000 },
      tournament(5, server, 0),
    ],
    server,
  );
  expect(view.querySelectorAll('[aria-label="開催中の大会"] h2')).toHaveLength(1);
  expect(view.querySelector('header a[href="/tournaments/1"]')?.textContent).toBe("大会開催中+1");
  expect(view.textContent).toContain("残り 2分");
});

test("通信失敗中も時刻が進み、終了時刻からホームとヘッダーの両方を消す", async () => {
  const view = page();
  clock.advance(0);
  await respond([tournament(1, Date.now(), 6500)]);
  clock.advance(5000);
  loads().at(-1)!.reject();
  await flush();
  expect(view.querySelector('[aria-label="開催中の大会"]')).not.toBeNull();
  clock.advance(1500);
  await flush();
  expect(view.querySelector('[aria-label="開催中の大会"]')).toBeNull();
  expect(view.querySelector('header a[href="/tournaments/1"]')).toBeNull();
});

test("開催前の取得済み大会は通信失敗中も開始時刻まで表示する", async () => {
  const view = page();
  const now = Date.now();
  clock.advance(0);
  loads()[0]!.respond({
    current: [],
    upcoming: [{ ...tournament(1, now), status: "upcoming", startsAtMs: now + 6500 }],
    serverTimeMs: now,
  });
  await flush();
  expect(view.querySelector('[aria-label="大会"]')).not.toBeNull();
  clock.advance(5000);
  loads()[1]!.reject();
  await flush();
  expect(view.querySelector('[aria-label="大会"]')).not.toBeNull();
  clock.advance(1500);
  await flush();
  expect(view.querySelector('[aria-label="大会"]')).toBeNull();
});

test("同じ大会案内を読み直しても描画せず、応答のサーバー時刻で終了時刻を補正する", async () => {
  let commits = 0;
  const view = render(
    wrap()(
      <Profiler id="active-tournaments" onRender={() => commits++}>
        <ActiveTournamentProvider>
          <LazyTournamentLobbyBand />
        </ActiveTournamentProvider>
      </Profiler>,
    ),
  );
  const serverTimeMs = Date.now();
  const current = [tournament(1, serverTimeMs, 6800)];
  clock.advance(0);
  await respond(current, serverTimeMs);
  clock.advance(4999);
  expect(loads()).toHaveLength(1);
  clock.advance(1);
  expect(loads()).toHaveLength(2);
  const afterClock = commits;
  await respond(current, serverTimeMs + 6100);
  expect(commits).toBe(afterClock);
  clock.advance(699);
  expect(view.textContent).toContain("四人将棋大会1");
  clock.advance(1);
  expect(view.textContent).not.toContain("四人将棋大会1");
});

test("初回失敗では表示せず再取得で回復し、非表示で中断・復帰時に期限を再確認する", async () => {
  const view = page();
  clock.advance(0);
  loads()[0]!.reject();
  await flush();
  expect(view.textContent).not.toContain("大会開催中");
  clock.advance(5000);
  await respond([tournament(1, Date.now(), 6000)]);
  act(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const count = loads().length;
  clock.advance(10000);
  expect(loads()).toHaveLength(count);
  act(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await flush();
  expect(loads()).toHaveLength(count + 1);
  expect(view.querySelector('[aria-label="開催中の大会"]')).toBeNull();
});

test("対局画面へ移ると取得を中止し、古い応答で案内を復活させない", async () => {
  const view = page();
  clock.advance(0);
  act(() => view.querySelector<HTMLAnchorElement>('a[href="/rooms/12345"]')!.click());
  await flush();
  expect(loads()[0]!.init.signal!.aborted).toBe(true);
  await respond([tournament()]);
  clock.advance(10000);
  expect(loads()).toHaveLength(1);
  expect(view.textContent).not.toContain("大会開催中");
});

test("全ゲームを1回で取得し、四人五目並べ大会のテーマでホームとヘッダーを表示する", async () => {
  const view = page();
  clock.advance(0);
  expect(loads()[0]!.url).toContain("game=all");
  const value = {
    ...tournament(),
    name: "五目大会",
    ruleVersion: 2 as const,
    settings: {
      game: "four-gomoku" as const,
      mode: "singles" as const,
      timeControl: { mainTimeMs: 0 as const, byoyomiMs: 30000 as const },
    },
  };
  await respond([value]);
  expect(view.querySelector('header a[href="/tournaments/1"]')?.className).toContain(
    "game-theme-gomoku",
  );
  expect(view.querySelector('[aria-label="開催中の大会"]')?.textContent).toContain("五目大会");
});

function forGame(value: TournamentPublic, game: "four-reversi" | "four-gomoku") {
  const settings: TournamentSettings = {
    game,
    mode: "singles",
    timeControl: { mainTimeMs: 0, byoyomiMs: 30_000 },
  };
  return { ...value, ruleVersion: 2 as const, settings };
}

test("帯は開催前も含めて並べ、表示対象の本人状態だけを読み、公開情報の更新では再取得しない", async () => {
  const view = render(
    wrap(profile)(
      <ActiveTournamentProvider>
        <LazyTournamentLobbyBand />
      </ActiveTournamentProvider>,
    ),
  );
  const serverTimeMs = Date.now();
  const publicData = {
    current: [tournament(3, serverTimeMs), tournament(1, serverTimeMs, 10_000)],
    upcoming: [
      {
        ...forGame(tournament(5, serverTimeMs, 120_000), "four-gomoku"),
        status: "upcoming",
        startsAtMs: serverTimeMs + 40_000,
      },
      {
        ...forGame(tournament(4, serverTimeMs, 120_000), "four-reversi"),
        status: "upcoming",
        startsAtMs: serverTimeMs + 20_000,
      },
    ],
    serverTimeMs,
  };
  clock.advance(0);
  loads()[0]!.respond(publicData);
  await flush();
  const band = view.querySelector('section[aria-label="大会"]')!;
  const links = () => [...band.querySelectorAll("article a")];
  expect(links().map((link) => link.getAttribute("href"))).toEqual([
    "/tournaments/1",
    "/tournaments/4",
    "/tournaments/5",
  ]);
  expect(links().map((link) => link.textContent)).toEqual(["詳細へ", "詳細へ", "詳細へ"]);
  clock.advance(0);
  const participation = () => requests.filter(({ url }) => url.endsWith("/participation"));
  expect(participation().map(({ url }) => url)).toEqual(
    [1, 4, 5].map((id) => `/api/tournaments/${id}/participation`),
  );
  const state = { status: "idle", controller: "none", controllerVersion: 0 };
  participation()[0]!.respond({ ...state, entered: true });
  participation()[1]!.respond({ ...state, entered: false });
  participation()[2]!.reject();
  await flush();
  expect(links().map((link) => link.textContent)).toEqual(["大会に参加", "エントリー", "詳細へ"]);
  clock.advance(5000);
  expect(loads()).toHaveLength(2);
  loads()[1]!.respond({ ...publicData, serverTimeMs: serverTimeMs + 5000 });
  await flush();
  expect(participation()).toHaveLength(3);

  for (const visibilityState of ["hidden", "visible"]) {
    act(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: visibilityState,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
  await flush();
  expect(loads()).toHaveLength(3);
  expect(participation()).toHaveLength(6);
  expect(links().map((link) => link.textContent)).toEqual(["詳細へ", "詳細へ", "詳細へ"]);
});

test("帯の大会を画面に表示したときだけ1回記録し、操作を別に記録する", async () => {
  const observer = Object.getOwnPropertyDescriptor(window, "IntersectionObserver");
  const sendBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon");
  const reports: Blob[] = [];
  let show: ((ratio: number) => void) | undefined;
  class Observer {
    constructor(callback: IntersectionObserverCallback) {
      show = (ratio) =>
        callback(
          [{ isIntersecting: true, intersectionRatio: ratio } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
    }
    observe() {}
    disconnect() {}
  }
  Object.defineProperty(window, "IntersectionObserver", { configurable: true, value: Observer });
  Object.defineProperty(navigator, "sendBeacon", {
    configurable: true,
    value: (_url: string, data: Blob) => (reports.push(data), true),
  });
  resetFunnelEventsForTest();
  try {
    const view = page();
    clock.advance(0);
    await respond([tournament()]);
    expect(reports).toHaveLength(0);
    show!(0);
    expect(reports).toHaveLength(0);
    show!(0.1);
    show!(1);
    expect(reports).toHaveLength(1);
    act(() => view.querySelector<HTMLAnchorElement>('section a[href="/tournaments/1"]')!.click());
    expect(await Promise.all(reports.map(async (blob) => JSON.parse(await blob.text())))).toEqual([
      {
        name: "tournament_cta_viewed",
        tournamentId: 1,
        game: "four-shogi",
        placement: "general_lobby",
        status: "active",
        entryStatus: "not_entered",
      },
      {
        name: "tournament_cta_clicked",
        tournamentId: 1,
        game: "four-shogi",
        placement: "general_lobby",
        status: "active",
        action: "entry",
      },
    ]);
  } finally {
    if (observer) Object.defineProperty(window, "IntersectionObserver", observer);
    else Reflect.deleteProperty(window, "IntersectionObserver");
    if (sendBeacon) Object.defineProperty(navigator, "sendBeacon", sendBeacon);
    else Reflect.deleteProperty(navigator, "sendBeacon");
  }
});
