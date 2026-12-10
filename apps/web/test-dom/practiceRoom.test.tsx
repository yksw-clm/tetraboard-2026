import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import {
  gameCatalog,
  gameIds,
  practicePath,
  practiceRoutePath,
  type GameId,
} from "@tetraboard/protocol/games";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AccountLayout } from "../src/features/account/AccountSession";
import { FourReversiLobbyPage } from "../src/features/lobby/FourReversiLobbyPage";
import { Component as PracticePage } from "../src/features/practice/PracticePage";
import { practiceViews } from "../src/features/practice/practiceViews";
import { practiceStorageKey } from "../src/features/practice/practiceStorage";
import { ActiveTournamentProvider } from "../src/features/tournaments/ActiveTournamentProvider";
import { resetFunnelEventsForTest } from "../src/shared/funnelEvents";
import { profile } from "../test/fixtures/account";
import { act, clock, flush, mockMobileLobby, press, render, requests, rerender } from "./harness";
import { installSocket, Socket } from "./socket";

const originalBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon");
const originalWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
beforeEach(() => {
  resetFunnelEventsForTest();
  localStorage.setItem("tetraboard:four-shogi-tutorial:seen", "1");
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: undefined });
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: undefined });
});
afterEach(() => {
  if (originalBeacon) Object.defineProperty(navigator, "sendBeacon", originalBeacon);
  else Reflect.deleteProperty(navigator, "sendBeacon");
  if (originalWorker) Object.defineProperty(globalThis, "Worker", originalWorker);
  else Reflect.deleteProperty(globalThis, "Worker");
});

async function warmPracticeChunks() {
  await Promise.all([
    import("../src/features/practice/fourReversiCpuAction"),
    import("../src/features/practice/fourGomokuCpuAction"),
    import("../src/features/practice/fourShogiPracticeReplay"),
    import("../src/features/practice/shogiPracticeReplay"),
  ]);
}

async function mount(path: string, resume?: GameId) {
  await Promise.all([
    import("../src/features/practice/FourReversiPracticeView"),
    import("../src/features/practice/FourShogiPracticeView"),
    import("../src/features/practice/ReversiPracticeView"),
    import("../src/features/practice/ShogiPracticeView"),
    import("../src/features/practice/GomokuPracticeView"),
    import("../src/features/practice/FourGomokuPracticeView"),
  ]);
  const RestoredView = resume && practiceViews[resume];
  const router = createMemoryRouter(
    [
      {
        element: (
          <ActiveTournamentProvider>
            <AccountLayout />
          </ActiveTournamentProvider>
        ),
        children: [
          {
            path: practiceRoutePath,
            element: RestoredView ? <RestoredView resume /> : <PracticePage />,
          },
          { path: gameCatalog["four-reversi"].lobbyPath, element: <FourReversiLobbyPage /> },
          { path: "/games/:gameId", element: <p>ゲームロビー</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const view = render(<RouterProvider router={router} />);
  await act(warmPracticeChunks);
  await flush();
  return {
    view,
    router,
    close() {
      rerender(view, null);
      router.dispose();
    },
  };
}

function dialog() {
  const node = document.querySelector<HTMLElement>('[role="dialog"]');
  if (!node) throw new Error("ダイアログがありません。");
  return node;
}

function savedMatch(game: GameId) {
  return JSON.parse(sessionStorage.getItem(practiceStorageKey(game))!) as {
    id: string;
    level: number;
    mode: string;
    entry: string;
    endReported: boolean;
  };
}

function events() {
  return requests
    .filter(({ url }) => url === "/api/funnel-events")
    .map(({ init }) => JSON.parse(String(init.body)));
}

test("ロビーから選択した条件で新しい対局を計測し、再戦した条件を次のロビーで使う", async () => {
  const game = "four-reversi";
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  const existing = await mount(practicePath(game));
  const previousId = savedMatch(game).id;
  existing.close();

  const setup = await mount(gameCatalog[game].lobbyPath);
  try {
    const { view, router } = setup;
    await act(async () => {
      press(view, "CPUと遊ぶ");
      await import("../src/features/lobby/PracticeLevelDialog");
    });
    act(() => {
      dialog().querySelector<HTMLInputElement>('input[name="mode"][value="doubles"]')!.click();
      dialog().querySelector<HTMLInputElement>('input[name="cpu-level"][value="2"]')!.click();
    });
    press(dialog(), "対局を始める");
    await flush();
    expect(router.state.location.pathname).toBe(practicePath(game));
    expect(router.state.location.search).toBe("");
    const started = savedMatch(game);
    expect(started).toMatchObject({ entry: "lobby", level: 2, mode: "doubles" });
    expect(started.id).not.toBe(previousId);
    expect(events().at(-1)).toEqual({
      name: "local_cpu_match_started",
      game,
      localMatchId: started.id,
      cpuLevel: 2,
      entry: "lobby",
      mode: "doubles",
      cpus: 3,
    });
    expect(
      requests.some(({ url, init }) => url.startsWith("/api/rooms") && init.method === "POST"),
    ).toBe(false);
    expect(requests.some(({ url }) => url.startsWith("/api/account/guest"))).toBe(false);

    press(view, "投了");
    press(dialog(), "投了する");
    await flush();
    press(dialog(), "Lv1");
    press(dialog(), "シングルス");
    press(dialog(), "もう一局");
    expect(savedMatch(game)).toMatchObject({ entry: "rematch", level: 1, mode: "singles" });
    press(view, "退室");
    press(dialog(), "退室する");
    press(view, "CPUと遊ぶ");
    expect(dialog().querySelector<HTMLInputElement>('input[name="mode"]:checked')?.value).toBe(
      "singles",
    );
    expect(dialog().querySelector<HTMLInputElement>('input[name="cpu-level"]:checked')?.value).toBe(
      "1",
    );
  } finally {
    setup.close();
    random.mockRestore();
  }
});

test.each([...gameIds])(
  "%s の直 URL から開始・投了し、結果を再読み込みしても通信は本人確認と計測だけ",
  async (game) => {
    const random = spyOn(Math, "random").mockReturnValue(0.99);
    const restoreSocket = installSocket();
    const path = practicePath(game);
    const first = await mount(path);
    try {
      const { view } = first;
      const { name, capacity, hasModes } = gameCatalog[game];
      expect(view.querySelector(`[aria-label="${name}の盤面"]`)).not.toBeNull();
      expect(view.querySelectorAll('[data-testid="player-card"]')).toHaveLength(capacity);
      expect(
        view.querySelector('[data-testid="player-card"][aria-label*="あなた"]')?.textContent,
      ).toContain("プレイヤー");
      expect(view.textContent).toContain("練習対局ではチャットを使えません。");
      expect(view.textContent).toContain("CPU Lv1");
      expect(view.textContent).not.toMatch(/#00000|共有|招待|フィードバック|スタンプ/);
      expect(view.querySelector('textarea, input, [aria-label="対局時計"]')).toBeNull();
      const started = savedMatch(game);
      expect(started).toMatchObject({ mode: "singles", level: 1, entry: "direct" });
      requests.find(({ url }) => url === "/api/account/session")!.respond({ user: profile });
      await flush();
      expect(
        view.querySelector('[data-testid="player-card"][aria-label*="あなた"]')?.textContent,
      ).toContain(profile.name);
      press(view, "投了");
      press(dialog(), "投了する");
      await act(warmPracticeChunks);
      expect(dialog().textContent).toContain("対局結果");
      expect(dialog().textContent).not.toMatch(/持ち時間|秒読み/);
      expect(dialog().querySelector('[aria-label="次の対局のモード"]') !== null).toBe(hasModes);
      expect(events()).toEqual([
        expect.objectContaining({
          name: "local_cpu_match_started",
          game,
          localMatchId: started.id,
          mode: "singles",
          cpus: capacity - 1,
        }),
        expect.objectContaining({
          name: "local_cpu_match_ended",
          game,
          localMatchId: started.id,
          reason: "resigned",
          result: "completed",
        }),
      ]);
      first.close();
      const resumed = await mount(path, game);
      try {
        expect(savedMatch(game)).toMatchObject({
          id: started.id,
          level: 1,
          mode: "singles",
          endReported: true,
        });
        expect(dialog().textContent).toContain("対局結果");
        expect(events()).toHaveLength(2);
        press(dialog(), "Lv2");
        press(dialog(), "もう一局");
        expect(savedMatch(game)).toMatchObject({ level: 2, mode: "singles", entry: "rematch" });
        expect(savedMatch(game).id).not.toBe(started.id);
        clock.advance(5500);
        expect(Socket.instances).toHaveLength(0);
        expect(
          requests.every(
            ({ url, init }) =>
              (url === "/api/account/session" && (init.method ?? "GET") === "GET") ||
              (url === "/api/funnel-events" && init.method === "POST"),
          ),
        ).toBe(true);
      } finally {
        resumed.close();
      }
    } finally {
      first.close();
      random.mockRestore();
      restoreSocket();
    }
  },
);

test.each(gameIds.filter((game) => gameCatalog[game].hasModes))(
  "%s でやり直す・もう一局からダブルスのチーム戦を始められる",
  async (game) => {
    const random = spyOn(Math, "random").mockReturnValue(0.99);
    const setup = await mount(practicePath(game));
    try {
      const { view } = setup;
      press(view, "やり直す");
      press(dialog(), "ダブルス");
      press(dialog(), "Lv2");
      press(dialog(), "やり直す");
      expect(savedMatch(game)).toMatchObject({ mode: "doubles", level: 2, entry: "restart" });
      expect(view.querySelector("dl")?.textContent).toContain("ダブルス");
      const cards = [...view.querySelectorAll('[data-testid="player-card"]')];
      const badgeSelector =
        game === "four-shogi" ? '[aria-label^="担当方向"]' : '[data-testid="player-stone-count"]';
      expect(
        cards.map((card) => card.querySelector(badgeSelector)?.getAttribute("aria-label")),
      ).toEqual(
        game === "four-shogi"
          ? ["担当方向 南", "担当方向 西", "担当方向 北", "担当方向 東"]
          : ["黒、2石", "白、2石", "赤、2石", "青、2石"].map((label) =>
              game === "four-gomoku" ? label.replace("2石", "0石") : label,
            ),
      );
      press(view, "投了");
      press(dialog(), "投了する");
      await flush();
      expect(dialog().textContent).not.toMatch(/[1-4]位/);
      expect(dialog().textContent).toContain(
        game === "four-shogi" ? "西・東チーム" : "白・青チーム",
      );
      expect(dialog().textContent).toContain("勝利");
      expect(events().at(-1)).toMatchObject({ result: "completed", rank: 2, reason: "resigned" });
      expect(dialog().querySelector('button[aria-pressed="true"]')?.textContent).toBe("ダブルス");
      press(dialog(), "シングルス");
      press(dialog(), "もう一局");
      expect(savedMatch(game)).toMatchObject({ mode: "singles", level: 2, entry: "rematch" });
      press(view, "投了");
      press(dialog(), "投了する");
      await act(warmPracticeChunks);
      press(dialog(), "ダブルス");
      press(dialog(), "Lv1");
      press(dialog(), "もう一局");
      expect(savedMatch(game)).toMatchObject({ mode: "doubles", level: 1, entry: "rematch" });
    } finally {
      setup.close();
      random.mockRestore();
    }
  },
);

test("767px以下は盤面・ルームの2タブだけで、ルームから退室できる", async () => {
  const mobile = mockMobileLobby();
  const setup = await mount(practicePath("reversi"));
  try {
    expect([...setup.view.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual([
      "盤面",
      "ルーム",
    ]);
    expect(setup.view.textContent).not.toContain("練習対局ではチャットを使えません。");
    act(() => setup.view.querySelector<HTMLElement>('[role="tab"][data-key="room"]')!.click());
    press(setup.view, "退室");
    press(dialog(), "退室する");
    expect(setup.router.state.location.pathname).toBe(gameCatalog.reversi.lobbyPath);
  } finally {
    setup.close();
    mobile.mockRestore();
  }
});

test("未知のゲームの練習 URL は対局を開始せずページが見つからないと案内する", async () => {
  const setup = await mount("/games/unknown/practice");
  try {
    expect(setup.view.textContent).toContain("ページが見つかりません。");
    expect(events()).toHaveLength(0);
  } finally {
    setup.close();
  }
});
