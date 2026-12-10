import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { DailyPuzzle } from "@tetraboard/daily-puzzle";
import {
  fourGomokuPuzzle,
  fourReversiPuzzle,
  fourShogiPuzzle,
  gomokuPuzzle,
  placeStone,
  reversiPuzzle,
  shogiPuzzle,
} from "@tetraboard/daily-puzzle/samples";
import { dailyPuzzleDate, dailyPuzzleDayStartMs } from "@tetraboard/daily-puzzle/schedule";
import type { DailyPuzzleRecord, DailyPuzzleResultInput } from "@tetraboard/protocol/daily-puzzles";
import type { AccountProfile } from "@tetraboard/protocol";
import { AccountContext } from "../src/features/account/useAccount";
import { Component as DailyPuzzlePage } from "../src/features/dailyPuzzle/DailyPuzzlePage";
import { DailyPuzzlePanel } from "../src/features/dailyPuzzle/DailyPuzzlePanel";
import {
  dailyPuzzleStorageKey,
  dailyPuzzleTabs,
  readLocalProgress,
} from "../src/features/dailyPuzzle/dailyPuzzleRecord";
import { resetFunnelEventsForTest } from "../src/shared/funnelEvents";
import {
  createPreloadRecovery,
  preloadRecovery,
  preloadRecoveryMessage,
} from "../src/shared/preloadRecovery";
import { AppRouteErrorPage } from "../src/shared/ui/AppErrorPage";
import { publicOrigin } from "../src/seo/lobbyMetadata";
import { profile } from "../test/fixtures/account";
import { act, clock, flush, press, render, requests, rerender } from "./harness";

const puzzles = [fourShogiPuzzle, gomokuPuzzle, reversiPuzzle, shogiPuzzle].map((puzzle) => ({
  game: puzzle.game,
  puzzle,
}));
const unscheduledPuzzles = [fourGomokuPuzzle, fourReversiPuzzle].map((puzzle) => ({
  game: puzzle.game,
  puzzle,
}));
const emptyRecord: DailyPuzzleRecord = {
  results: [],
  streak: 0,
  longestStreak: 0,
  clearedCount: 0,
  finishedCount: 0,
};
const originalBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon");
const beacon = mock((_url: string, _body: Blob) => true);
const wrongMoveMessage = "ちがいます。最初の局面に戻します。";
const gameNames = ["将棋", "四人将棋", "リバーシ", "五目並べ"];

beforeEach(() => {
  resetFunnelEventsForTest();
  beacon.mockClear();
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: beacon });
});
afterEach(() => {
  if (originalBeacon) Object.defineProperty(navigator, "sendBeacon", originalBeacon);
  else Reflect.deleteProperty(navigator, "sendBeacon");
});

function renderDaily(path = "/daily", user: AccountProfile | null = null) {
  return mountDaily(path, user).view;
}

function renderPuzzlePanel(puzzle: DailyPuzzle) {
  function StandalonePanel() {
    const [result, setResult] = useState<DailyPuzzleResultInput["result"]>();
    return (
      <DailyPuzzlePanel
        puzzle={puzzle}
        result={result}
        showWrongMove={false}
        onMoveChecked={() => {}}
        onFinish={setResult}
      />
    );
  }
  return render(<StandalonePanel />);
}

function mountDaily(path: string, user: AccountProfile | null = null, loading = false) {
  const router = createMemoryRouter(
    [{ path: "/daily/:number?", Component: DailyPuzzlePage, ErrorBoundary: AppRouteErrorPage }],
    { initialEntries: [path] },
  );
  const withAccount = (user: AccountProfile | null, loading: boolean) => (
    <AccountContext.Provider
      value={{ user, loading, error: null, refresh: async () => {}, update: () => {} }}
    >
      <RouterProvider router={router} />
    </AccountContext.Provider>
  );
  const view = render(withAccount(user, loading));
  return {
    view,
    setAccount: (user: AccountProfile | null) => rerender(view, withAccount(user, false)),
  };
}

function todaysDate() {
  return dailyPuzzleDate(Date.now());
}

function round(record: DailyPuzzleRecord | null = null, date = todaysDate()) {
  return { number: 12, date, puzzles, record };
}

function request(suffix: string) {
  const entry = requests.findLast(({ url }) => url === `/api/daily-puzzles/${suffix}`);
  if (!entry) throw new Error(`Missing daily request: ${suffix}`);
  return entry;
}

function clickLabel(root: ParentNode, label: string) {
  const node = root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!node) throw new Error(`Missing button: ${label}`);
  act(() => node.click());
}

function expectResultIcon(cell: HTMLElement, label: string) {
  const icon = cell.querySelector(`svg[role="img"][aria-label="${label}"]`);
  expect(icon?.getAttribute("aria-hidden")).toBe("false");
  expect(icon?.querySelector("path")?.getAttribute("d")).toBeTruthy();
}

function square(root: ParentNode, name: string) {
  const node = root.querySelector<HTMLButtonElement>(
    `button[data-square="${name}"], button[aria-label^="${name} "], button[aria-label^="${name}："]`,
  );
  if (!node) throw new Error(`Missing square: ${name}`);
  return node;
}

function move(root: ParentNode, from: string, to: string, promote = false) {
  act(() => square(root, from).click());
  act(() => square(root, to).click());
  if (promote) clickLabel(document.body, "成る");
}

async function waitFor(predicate: () => unknown) {
  for (let index = 0; index < 50; index++) {
    await flush();
    if (predicate()) return;
    await act(async () => Bun.sleep(1));
    clock.advance(20);
  }
  throw new Error("Daily puzzle did not render");
}

async function playBoard(view: HTMLElement, label: string, firstCell: string) {
  clickLabel(view, label);
  await waitFor(() => view.querySelector(`[aria-label="${firstCell}"]`));
  return view.querySelector<HTMLElement>(`[aria-label="${firstCell}"]`)!;
}

async function events() {
  return Promise.all(
    beacon.mock.calls.map(async ([url, body]) => {
      expect(url).toBe("/api/funnel-events");
      return JSON.parse(await body.text()) as unknown;
    }),
  );
}

test("正解の応手を順に表示し、途中のまちがいは初期局面に戻して回数を残さない", async () => {
  const view = renderDaily("/daily/12?ref=share");
  request("12").respond(round());
  await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
  expect(view.querySelector("h1")?.textContent).toStartWith("今日のパズル #12");
  expect(view.querySelector("h1 time")?.getAttribute("datetime")).toBe(todaysDate());
  move(view, "C3", "A3", true);
  expect(square(view, "A1").getAttribute("aria-label")).toContain("王");
  clock.advance(240);
  expect(square(view, "B1").getAttribute("aria-label")).toContain("王");
  clock.advance(240);
  move(view, "D5", "C5");
  expect(view.textContent).toContain(wrongMoveMessage);
  clock.advance(649);
  expect(square(view, "C5").getAttribute("aria-label")).toContain("飛");
  clock.advance(1);
  expect(square(view, "C3").getAttribute("aria-label")).toContain("飛");
  expect(square(view, "A1").getAttribute("aria-label")).toContain("王");
  clock.advance(3000);
  expect(view.textContent).toContain(wrongMoveMessage);
  expect(readLocalProgress()[12]).toEqual({
    date: todaysDate(),
    started: ["shogi"],
    results: {},
    lastGame: undefined,
  });

  move(view, "C3", "A3", true);
  expect(view.textContent).not.toContain(wrongMoveMessage);
  clock.advance(240);
  clock.advance(240);
  move(view, "D5", "D1", true);
  expect(view.textContent).toContain(`正解！　${shogiPuzzle.explanation}`);
  expect(square(view, "D1").getAttribute("aria-label")).toContain("龍");
  expect(readLocalProgress()[12]?.results.shogi).toMatchObject({ result: "cleared" });
  expect(await events()).toEqual([
    { name: "daily_puzzle_opened", number: 12, source: "share" },
    { name: "daily_puzzle_started", number: 12, game: "shogi" },
  ]);
});

test("誤答後に別のゲームへ切り替えると、元のゲームへ戻っても案内を出さない", async () => {
  const view = renderDaily();
  request("today").respond(round());
  await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
  const reversi = await playBoard(view, "リバーシ", "リバーシの盤面");
  act(() => square(reversi, "A4").click());
  clock.advance(650);
  expect(view.textContent).toContain(wrongMoveMessage);

  await playBoard(view, "将棋", "将棋の盤面");
  await playBoard(view, "リバーシ", "リバーシの盤面");
  expect(view.textContent).not.toContain(wrongMoveMessage);
  expect(square(reversi, "A4").getAttribute("aria-label")).toContain("空き");
});

test("降参の確認でキャンセルでき、確定後は解説と1手ずつの見直しを表示する", async () => {
  const view = renderDaily();
  request("today").respond(round());
  await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
  press(view, "降参して答えを見る");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
    "答えを見ると、この問題は降参になります。",
  );
  press(document.body, "キャンセル");
  expect(readLocalProgress()[12]?.results.shogi).toBeUndefined();
  press(view, "降参して答えを見る");
  press(document.body, "答えを見る");
  expect(view.textContent).toContain(shogiPuzzle.explanation);
  expect(readLocalProgress()[12]?.results.shogi?.result).toBe("gave_up");
  expect(square(view, "C3").getAttribute("aria-label")).toContain("飛");
  press(view, "次へ");
  expect(square(view, "A3").getAttribute("aria-label")).toContain("龍");
  press(view, "次へ");
  expect(square(view, "B1").getAttribute("aria-label")).toContain("王");
  press(view, "前へ");
  expect(square(view, "A1").getAttribute("aria-label")).toContain("王");
  expect(view.textContent).not.toContain("降参して答えを見る");
  expect(await events()).toEqual([{ name: "daily_puzzle_opened", number: 12, source: "direct" }]);
});

test("四人五目並べは出題中も解説中も共通レイアウトが計算した盤サイズを使う", async () => {
  const view = renderPuzzlePanel(fourGomokuPuzzle);
  const board = () => view.querySelector('[aria-label="四人五目並べの盤面"]');
  await waitFor(board);
  expect(board()?.classList.contains("w-[var(--board-size)]")).toBe(true);

  press(view, "降参して答えを見る");
  press(document.body, "答えを見る");
  expect(view.textContent).toContain(fourGomokuPuzzle.explanation);
  press(view, "次へ");
  expect(board()?.classList.contains("w-[var(--board-size)]")).toBe(true);
});

test("最後の五目並べを降参した直後も、結果画面の全タブに同じ見た目で名前と印が出る", async () => {
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({
      12: {
        date: todaysDate(),
        results: Object.fromEntries(
          dailyPuzzleTabs
            .slice(0, -1)
            .map(([game]) => [game, { result: "gave_up", finishedAtMs: Date.now() }]),
        ),
      },
    }),
  );
  const view = renderDaily();
  request("today").respond(round());
  await waitFor(() => view.querySelector('[aria-label="五目並べの盤面"]'));
  await playBoard(view, "将棋（降参）", "将棋の盤面");
  await playBoard(view, "五目並べ", "五目並べの盤面");
  press(view, "降参して答えを見る");
  press(document.body, "答えを見る");
  expect(view.textContent).toContain("4問中0問クリア");
  const resultsHeading = view.querySelector<HTMLHeadingElement>("#daily-results-heading")!;
  expect(document.activeElement).toBe(resultsHeading);
  expect(resultsHeading.tabIndex).toBe(-1);
  expect(resultsHeading.classList.contains("outline-none")).toBe(true);

  const tabs = [...view.querySelectorAll<HTMLButtonElement>('[aria-label="ゲーム"] button')];
  expect(tabs.map((tab) => tab.textContent)).toEqual(gameNames);
  for (const tab of tabs) expectResultIcon(tab, "降参");
  expect(tabs.map((tab) => tab.getAttribute("aria-pressed"))).toEqual(Array(4).fill("false"));
  expect(new Set(tabs.map((tab) => tab.className)).size).toBe(1);
  expect(tabs.every((tab) => !tab.disabled && !tab.hidden)).toBe(true);
});

test("旧6ゲーム分の端末記録を保持し、配信中の4問で結果・共有文・連続日数・クリア率を表示する", async () => {
  const date = todaysDate();
  const yesterdayAt = dailyPuzzleDayStartMs(date) - 1;
  const yesterday = dailyPuzzleDate(yesterdayAt);
  const legacyResult = { result: "gave_up", finishedAtMs: yesterdayAt } as const;
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({
      10: {
        date: dailyPuzzleDate(yesterdayAt - 86400000),
        results: Object.fromEntries(
          dailyPuzzleTabs.map(([game]) => [game, { result: "cleared", finishedAtMs: yesterdayAt }]),
        ),
      },
      11: {
        date: yesterday,
        results: Object.fromEntries([
          ...dailyPuzzleTabs.map(([game]) => [
            game,
            { result: "cleared", finishedAtMs: yesterdayAt },
          ]),
          ["four-reversi", legacyResult],
          ["four-gomoku", legacyResult],
        ]),
      },
      12: {
        date,
        results: { "four-reversi": legacyResult, "four-gomoku": legacyResult },
      },
    }),
  );
  const view = renderDaily("/daily", { ...profile, isGuest: true });
  request("today").respond(round());
  await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
  move(view, "C3", "A3", true);
  clock.advance(240);
  clock.advance(240);
  move(view, "D5", "D1", true);
  const fourShogi = await playBoard(view, "四人将棋", "四人将棋の盤面");
  move(fourShogi, "I7", "H7");
  const reversi = await playBoard(view, "リバーシ", "リバーシの盤面");
  act(() => square(reversi, "A8").click());

  await playBoard(view, "五目並べ", "五目並べの盤面");
  press(view, "降参して答えを見る");
  press(document.body, "答えを見る");
  expect(view.textContent).toContain("4問中3問クリア");
  expect(view.querySelector('[aria-label="ゲーム"] [aria-pressed="true"]')).toBeNull();
  for (const selector of [
    '[aria-label="ゲーム"] button',
    '[aria-labelledby="daily-results-heading"] li',
  ]) {
    const cells = [...view.querySelectorAll<HTMLElement>(selector)];
    expect(cells.map((cell) => cell.textContent)).toEqual(gameNames);
    cells.forEach((cell, index) => expectResultIcon(cell, index === 3 ? "降参" : "クリア"));
  }
  expect([...view.querySelectorAll("dd")].map((node) => node.textContent)).toEqual([
    "2日",
    "2日",
    "91%",
  ]);
  expect(readLocalProgress()[11]?.results).toMatchObject({
    "four-reversi": legacyResult,
    "four-gomoku": legacyResult,
  });
  expect(readLocalProgress()[12]?.results).toMatchObject({
    "four-reversi": legacyResult,
    "four-gomoku": legacyResult,
  });
  const share = view.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
  const text = [
    `TetraBoard 今日のパズル #12（${date.slice(5).split("-").map(Number).join("/")}）`,
    "将棋🟩 四将🟩 リバ🟩 五目⬛",
    "4問中3問クリア ・ 連続2日",
    `${publicOrigin.replace(/^https:\/\//, "")}/daily/12?ref=share`,
  ].join("\n");
  expect(new URL(share.href).searchParams.get("text")).toBe(text);
  expect(share.getAttribute("href")).toStartWith("https://x.com/intent/post?");
  expect(view.querySelector('a[href="/games/gomoku/practice"]')).not.toBeNull();

  const clipboard = spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  try {
    press(view, "結果をコピー");
    await flush();
    expect(clipboard).toHaveBeenCalledWith(text);
    expect(view.textContent).toContain("結果をコピーしました。");
  } finally {
    clipboard.mockRestore();
  }
  act(() =>
    share.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }),
    ),
  );
  expect((await events()).slice(-3)).toEqual([
    { name: "daily_puzzle_completed", number: 12, clearedCount: 3 },
    { name: "daily_puzzle_share_clicked", number: 12 },
    { name: "daily_puzzle_share_clicked", number: 12 },
  ]);
  const reopened = renderDaily();
  const lobbyLink = view.querySelector<HTMLAnchorElement>('header a[aria-label="ロビーへ"]')!;
  act(() => lobbyLink.focus());
  request("today").respond(round());
  await waitFor(() => reopened.textContent?.includes("4問中3問クリア"));
  expect(document.activeElement).toBe(lobbyLink);
  await playBoard(reopened, "五目並べ（降参）", "五目並べの盤面");
  expect(reopened.textContent).toContain(gomokuPuzzle.explanation);
  press(reopened, "結果に戻る");
  expect(document.activeElement).not.toBe(reopened.querySelector("#daily-results-heading"));
  expect(reopened.querySelector('a[href="/games/gomoku/practice"]')).not.toBeNull();
  expect(requests.some(({ url }) => url.includes("/results"))).toBe(false);
});

test("配信中の結果を終了時刻順に引き継ぎ、表示中の過去回を再取得して、その後の結果も送る", async () => {
  const finishedAtMs = Date.now();
  const legacyResult = { result: "cleared", finishedAtMs } as const;
  const gomokuResult = { game: "gomoku", result: "cleared" } as const;
  const date = dailyPuzzleDate(finishedAtMs - 86400000);
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({
      12: {
        date,
        results: {
          gomoku: { result: "cleared", finishedAtMs: finishedAtMs - 1 },
          shogi: { result: "cleared", finishedAtMs },
          "four-reversi": legacyResult,
        },
        accountResults: { [profile.username!]: { "four-gomoku": legacyResult } },
      },
    }),
  );
  const view = renderDaily("/daily/12", profile);
  request("12").respond(round(emptyRecord, date));
  await waitFor(() => requests.some(({ url }) => url.endsWith("/results/import")));
  const imported = request("results/import");
  expect(JSON.parse(String(imported.init.body))).toEqual({
    results: [
      { ...gomokuResult, number: 12, finishedAtMs: finishedAtMs - 1 },
      { number: 12, game: "shogi", result: "cleared", finishedAtMs },
    ],
  });
  imported.respond({ record: emptyRecord });
  await flush();

  const gaveUp = { game: "shogi", result: "gave_up" } as const;
  request("12").respond(
    round(
      { ...emptyRecord, results: [gaveUp, gomokuResult], clearedCount: 1, finishedCount: 2 },
      date,
    ),
  );
  await waitFor(() => view.querySelector('[aria-label="四人将棋の盤面"]'));
  expect(view.querySelector('[aria-label="将棋（降参）"]')).not.toBeNull();
  expect(readLocalProgress()[12]?.results.shogi?.sentTo).toBe(profile.username!);
  move(view, "I7", "H7");
  await flush();
  const posted = request("results/import");
  expect(posted).not.toBe(imported);
  expect(posted.init.method).toBe("POST");
  const cleared = { game: "four-shogi", result: "cleared" } as const;
  expect(JSON.parse(String(posted.init.body))).toEqual({
    results: [{ ...cleared, number: 12, finishedAtMs: Date.now() }],
  });
  posted.respond({ record: emptyRecord });
  await flush();
  request("12").respond(
    round(
      {
        ...emptyRecord,
        results: [gaveUp, cleared, gomokuResult],
        finishedCount: 3,
        clearedCount: 2,
      },
      date,
    ),
  );
  await flush();
  expect(readLocalProgress()[12]?.accountResults?.[profile.username!]?.["four-shogi"]?.sentTo).toBe(
    profile.username!,
  );
  expect(readLocalProgress()[12]?.results["four-reversi"]).toEqual(legacyResult);
  expect(readLocalProgress()[12]?.accountResults?.[profile.username!]?.["four-gomoku"]).toEqual(
    legacyResult,
  );
});

test("404は既存の見つからない表示を出し、問題の検査に失敗した回はエラーにする", async () => {
  const missing = renderDaily();
  request("today").respond(null, 404);
  await flush();
  expect(missing.textContent).toContain("ページが見つかりません。");
  const invalid = renderDaily("/daily/12");
  const data = round();
  data.puzzles = data.puzzles.map((entry) =>
    entry.game === "shogi" ? { ...entry, puzzle: { ...shogiPuzzle, solution: [] } } : entry,
  );
  request("12").respond(data);
  await waitFor(() => invalid.querySelector('[role="alert"]'));
  expect(invalid.textContent).toContain("今日のパズルを読み込めませんでした。");
  expect(await events()).toEqual([]);
});

test.each([
  ["対象外を含む6問", [...puzzles, ...unscheduledPuzzles]],
  ["問題が欠けた3問", puzzles.slice(1)],
  ["対象外に差し替えた4問", [...puzzles.slice(1), unscheduledPuzzles[0]!]],
  ["重複のある4問", [...puzzles.slice(1), puzzles[1]!]],
] as const)("API が %s を返すと読み込みエラーになる", async (_label, invalidPuzzles) => {
  const view = renderDaily();
  request("today").respond({ ...round(), puzzles: invalidPuzzles });
  await waitFor(() => view.querySelector('[role="alert"]'));
  expect(view.textContent).toContain("今日のパズルを読み込めませんでした。");
  expect(await events()).toEqual([]);
});

test("登録者の送信に失敗した結果は端末に残り、次に開いたときに引き継ぐ", async () => {
  const view = renderDaily("/daily", profile);
  request("today").respond(round(emptyRecord));
  await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
  const reversi = await playBoard(view, "リバーシ", "リバーシの盤面");
  act(() => square(reversi, "A8").click());
  await flush();
  const failed = request("results/import");
  failed.respond(null, 503);
  await flush();
  expect(view.textContent).toContain("正解！");
  const result = readLocalProgress()[12]?.accountResults?.[profile.username!]?.reversi;
  expect(result).toMatchObject({ result: "cleared", finishedAtMs: expect.any(Number) });
  expect(result?.sentTo).toBeUndefined();

  const other = renderDaily("/daily", { ...profile, username: "other" });
  request("today").respond(round(emptyRecord));
  await waitFor(() => other.querySelector('[aria-label="リバーシ"]'));
  expect(request("results/import")).toBe(failed);

  renderDaily("/daily", profile);
  request("today").respond(round(emptyRecord));
  await waitFor(() => request("results/import") !== failed);
  expect(JSON.parse(String(request("results/import").init.body))).toEqual({
    results: [
      { number: 12, game: "reversi", result: "cleared", finishedAtMs: result?.finishedAtMs },
    ],
  });
});

test("localStorage の読み書きが拒否されても、画面内の記録で解答を続ける", async () => {
  const denied = () => {
    throw new Error("storage denied");
  };
  const read = spyOn(localStorage, "getItem").mockImplementation(denied);
  const write = spyOn(localStorage, "setItem").mockImplementation(denied);
  try {
    const view = renderDaily();
    request("today").respond(round());
    await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
    const reversi = await playBoard(view, "リバーシ", "リバーシの盤面");
    act(() => square(reversi, "A8").click());
    expect(view.textContent).toContain("正解！");
    expect(view.querySelector('[aria-label="リバーシ（クリア）"]')).not.toBeNull();
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});

test("四人リバーシでは正解後も最後の応手まで並べてからクリアになる", async () => {
  const view = renderPuzzlePanel(fourReversiPuzzle);
  const readBoard = () => view.querySelector('[aria-label="四人リバーシの盤面"]');
  await waitFor(readBoard);
  const board = readBoard()!;
  act(() => square(board, "A3").click());
  for (let index = 0; index < 4; index++) clock.advance(240);
  act(() => square(board, "G8").click());
  expect(view.textContent).not.toContain("正解！");
  for (const cell of ["F8", "A2", "H8"]) {
    clock.advance(240);
    expect(square(board, cell).getAttribute("aria-label")).toContain("直前の手");
  }
  clock.advance(240);
  expect(view.textContent).toContain("正解！");
});

test.each([
  [gomokuPuzzle, "五目並べ", ["E8", "E7", "E11"], 2],
  [fourGomokuPuzzle, "四人五目並べ", ["H8", "H11"], 4],
] as const)(
  "%s の正解手順を盤上で最後まで指すとクリアする",
  async (puzzle, name, moves, frames) => {
    const view = renderPuzzlePanel(puzzle);
    const readBoard = () => view.querySelector(`[aria-label="${name}の盤面"]`);
    await waitFor(readBoard);
    const board = readBoard()!;
    for (const cell of moves) {
      act(() => square(board, cell).click());
      for (let index = 0; index < frames; index++) clock.advance(240);
    }
    expect(view.textContent).toContain("正解！");
  },
);

test("共通ヘッダーからロビーとログインへ進め、タブ履歴がない結果の練習対局は将棋になる", async () => {
  const view = renderDaily();
  const date = todaysDate();
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({
      12: {
        date,
        results: Object.fromEntries(
          dailyPuzzleTabs.map(([game]) => [game, { result: "cleared", finishedAtMs: Date.now() }]),
        ),
      },
    }),
  );
  request("today").respond(round());
  await waitFor(() => view.textContent?.includes("4問中4問クリア"));
  expect(view.querySelector('header a[aria-label="ロビーへ"]')?.getAttribute("href")).toBe("/");
  expect(view.querySelector('header a[href="/login"]')?.textContent).toContain("登録・ログイン");
  expect(
    view.querySelector('nav[aria-label="下部ナビゲーション"] a[href="/login"]'),
  ).not.toBeNull();
  expect(view.querySelector('a[href="/games/shogi/practice"]')?.textContent).toContain(
    "CPUと一局遊ぶ",
  );
  expect(view.querySelector('[aria-label="ゲーム"] [aria-pressed="true"]')).toBeNull();
});

test("共有端末の送信済み結果は別アカウントの完了や引き継ぎに使わない", async () => {
  const date = todaysDate();
  const finishedAtMs = Date.now();
  const device = { result: "gave_up", finishedAtMs };
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({
      12: {
        date,
        results: {
          reversi: { ...device, sentTo: profile.username },
          gomoku: { ...device, sent: true },
        },
        accountResults: { [profile.username!]: { shogi: { ...device, sentTo: profile.username } } },
      },
    }),
  );
  const { view, setAccount } = mountDaily("/daily/12", profile);
  request("12").respond(
    round({
      ...emptyRecord,
      results: [
        { game: "reversi", result: "gave_up" },
        { game: "shogi", result: "gave_up" },
      ],
    }),
  );
  await waitFor(() => view.querySelector('[aria-label="リバーシ（降参）"]'));
  expect(view.querySelector('[aria-label="将棋（降参）"]')).not.toBeNull();

  setAccount({ ...profile, username: "other" });
  expect(view.textContent).toContain("今日のパズルを読み込んでいます…");
  request("12").respond(round(emptyRecord));
  await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
  expect(view.querySelector('[aria-label="リバーシ（降参）"]')).toBeNull();
  expect(requests.some(({ url }) => url.endsWith("/results/import"))).toBe(false);

  const reversi = await playBoard(view, "リバーシ", "リバーシの盤面");
  act(() => square(reversi, "A8").click());
  await flush();
  const cleared = { game: "reversi", result: "cleared" } as const;
  expect(JSON.parse(String(request("results/import").init.body))).toEqual({
    results: [{ ...cleared, number: 12, finishedAtMs: Date.now() }],
  });
  request("results/import").respond({ record: emptyRecord });
  await flush();
  request("12").respond(
    round({ ...emptyRecord, results: [cleared], clearedCount: 1, finishedCount: 1 }),
  );
  await flush();
  const saved = readLocalProgress()[12];
  expect(saved?.results.reversi?.sentTo).toBe(profile.username!);
  expect(saved?.accountResults?.other.reversi?.sentTo).toBe("other");
  expect(view.querySelector('[aria-label="リバーシ（クリア）"]')).not.toBeNull();
});

test("引き継ぎの送信後に再取得が失敗しても、その結果は別アカウントへ渡さない", async () => {
  const finishedAtMs = Date.now();
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({
      12: { date: todaysDate(), results: { shogi: { result: "gave_up", finishedAtMs } } },
    }),
  );
  const { view, setAccount } = mountDaily("/daily/12", profile);
  request("12").respond(round(emptyRecord));
  await waitFor(() => requests.some(({ url }) => url.endsWith("/results/import")));
  const imported = request("results/import");
  imported.respond({ record: emptyRecord });
  await flush();
  request("12").respond(null, 503);
  await flush();
  expect(view.querySelector('[aria-label="将棋（降参）"]')).not.toBeNull();

  setAccount({ ...profile, username: "other" });
  request("12").respond(round(emptyRecord));
  await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
  expect(request("results/import")).toBe(imported);
  expect(view.querySelector('[aria-label="将棋（降参）"]')).toBeNull();
});

test.each(["success", "failure"] as const)(
  "4問目を0時直前の時刻で送り、送信・再取得中は統計と共有を待機させる %s",
  async (outcome) => {
    const date = todaysDate();
    const midnight = dailyPuzzleDayStartMs(date) + 86400000;
    clock.elapseWallTime(midnight - Date.now() - 1000);
    const view = renderDaily("/daily/12", profile);
    const results = [
      ...dailyPuzzleTabs.map(([game]) => game),
      "four-reversi",
      "four-gomoku",
    ] as const;
    const priorResults = results
      .filter((game) => game !== "reversi")
      .map((game) => ({ game, result: "cleared" as const }));
    request("12").respond(
      round({ ...emptyRecord, results: priorResults, clearedCount: 3, finishedCount: 3 }, date),
    );
    await waitFor(() => view.querySelector('[aria-label="リバーシの盤面"]'));
    const finishedAtMs = Date.now();
    act(() => square(view, "A8").click());
    await flush();
    expect(view.textContent).toContain("4問中4問クリア");
    expect((await events()).at(-1)).toEqual({
      name: "daily_puzzle_completed",
      number: 12,
      clearedCount: 4,
    });
    const statValues = () => [...view.querySelectorAll("dd")].map((node) => node.textContent);
    const shareLink = () => view.querySelector<HTMLAnchorElement>('a[target="_blank"]');
    const copyButton = () =>
      [...view.querySelectorAll("button")].find((node) => node.textContent === "結果をコピー");
    expect(statValues()).toEqual(["…", "…", "…"]);
    expect(shareLink()).toBeNull();
    expect(copyButton()?.disabled).toBe(true);
    expect(
      [...view.querySelectorAll("button")].find(
        (node) => node.textContent === "Xでフォロワーに自慢する",
      )?.disabled,
    ).toBe(true);

    clock.advance(midnight - Date.now());
    const imported = request("results/import");
    expect(finishedAtMs).toBeLessThan(midnight);
    expect(Date.now()).toBe(midnight);
    expect(JSON.parse(String(imported.init.body))).toEqual({
      results: [{ number: 12, game: "reversi", result: "cleared", finishedAtMs }],
    });
    imported.respond({ record: { ...emptyRecord, streak: 2, longestStreak: 3 } });
    await flush();
    expect(statValues()).toEqual(["…", "…", "…"]);
    expect(shareLink()).toBeNull();

    if (outcome === "success") {
      request("12").respond(
        round(
          {
            results: [...priorResults, { game: "reversi", result: "cleared" }],
            streak: 2,
            longestStreak: 3,
            clearedCount: 4,
            finishedCount: 4,
          },
          date,
        ),
      );
    } else request("12").respond(null, 503);
    await flush();

    expect(statValues()).toEqual(
      outcome === "success" ? ["2日", "3日", "100%"] : ["0日", "0日", "100%"],
    );
    expect(new URL(shareLink()!.href).searchParams.get("text")).toContain(
      outcome === "success" ? "連続2日" : "連続0日",
    );
    expect(copyButton()?.disabled).toBe(false);
  },
);

test.each(["timer", "visibility", "numbered"] as const)(
  "日本時間0時に今日の回だけを読み直し、途中の盤を持ち越さない %s",
  async (source) => {
    const date = todaysDate();
    const midnight = dailyPuzzleDayStartMs(date) + 86400000;
    clock.elapseWallTime(midnight - Date.now() - 10000);
    const suffix = source === "numbered" ? "12" : "today";
    const view = renderDaily(suffix === "today" ? "/daily" : "/daily/12");
    const firstRequest = request(suffix);
    firstRequest.respond(round(null, date));
    await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
    move(view, "C3", "A3", true);
    clock.advance(240);
    clock.advance(240);
    expect(square(view, "A3").getAttribute("aria-label")).toContain("龍");

    if (source === "timer") {
      clock.advance(midnight - Date.now() - 1);
      expect(request(suffix)).toBe(firstRequest);
      clock.advance(1);
    } else {
      clock.elapseWallTime(midnight - Date.now());
      const original = Object.getOwnPropertyDescriptor(document, "visibilityState");
      try {
        Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
        act(() => document.dispatchEvent(new Event("visibilitychange")));
        expect(request(suffix)).toBe(firstRequest);
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value: "visible",
        });
        act(() => document.dispatchEvent(new Event("visibilitychange")));
      } finally {
        if (original) Object.defineProperty(document, "visibilityState", original);
        else Reflect.deleteProperty(document, "visibilityState");
      }
    }
    if (source === "numbered") {
      expect(requests.filter(({ url }) => url.startsWith("/api/daily-puzzles/"))).toEqual([
        firstRequest,
      ]);
      expect(square(view, "A3").getAttribute("aria-label")).toContain("龍");
      return;
    }
    expect(request("today")).not.toBe(firstRequest);
    request("today").respond({ ...round(), number: 13 });
    await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
    expect(view.textContent).toContain("今日のパズル #13");
    expect(square(view, "C3").getAttribute("aria-label")).toContain("飛");
    expect(
      (await events()).filter(
        (event) => (event as { name: string }).name === "daily_puzzle_opened",
      ),
    ).toEqual([
      { name: "daily_puzzle_opened", number: 12, source: "direct" },
      { name: "daily_puzzle_opened", number: 13, source: "direct" },
    ]);
  },
);

test("ログイン確認が終わるまでは問題を取得せず、確認後はサーバーの完了を反映する", async () => {
  const { view, setAccount } = mountDaily("/daily", null, true);
  await flush();
  expect(view.textContent).toContain("今日のパズルを読み込んでいます…");
  expect(requests.some(({ url }) => url.startsWith("/api/daily-puzzles/"))).toBe(false);
  setAccount(profile);
  request("today").respond(
    round({
      ...emptyRecord,
      results: [{ game: "shogi", result: "cleared" }],
      clearedCount: 1,
      finishedCount: 1,
    }),
  );
  await waitFor(() => view.querySelector('[aria-label="四人将棋の盤面"]'));
  expect(view.querySelector('[aria-label="将棋（クリア）"]')).not.toBeNull();
});

test("別の分岐で解いた最後の局面を出し、前へで正解手順の終点から見直せる", async () => {
  const data = round();
  const a4 = { move: placeStone("A4"), replies: [], next: [] };
  const alternate = {
    ...reversiPuzzle,
    solution: [{ ...reversiPuzzle.solution[0], next: [a4] }, a4],
  };
  data.puzzles = data.puzzles.map((entry) =>
    entry.game === "reversi" ? { ...entry, puzzle: alternate } : entry,
  );
  const view = renderDaily();
  request("today").respond(data);
  await waitFor(() => view.querySelector('[aria-label="将棋の盤面"]'));
  const board = await playBoard(view, "リバーシ", "リバーシの盤面");
  act(() => square(board, "A4").click());
  expect(view.textContent).toContain("正解！");
  expect(square(board, "A4").getAttribute("aria-label")).toContain("黒");
  expect(square(board, "A8").getAttribute("aria-label")).toContain("空き");
  press(view, "前へ");
  expect(square(board, "A4").getAttribute("aria-label")).toContain("黒");
  expect(square(board, "A8").getAttribute("aria-label")).toContain("黒");
  press(view, "前へ");
  expect(square(board, "A4").getAttribute("aria-label")).toContain("空き");
  expect(square(board, "A8").getAttribute("aria-label")).toContain("黒");
  press(view, "次へ");
  expect(square(board, "A4").getAttribute("aria-label")).toContain("黒");
});

test("デイリーパズルの preload エラーを共通の復旧案内と自動更新へ渡す", async () => {
  const stop = preloadRecovery.listen(window);
  const reload = mock(() => {});
  const recovery = createPreloadRecovery({ reload });
  const automatic = spyOn(preloadRecovery, "tryAutoReload").mockImplementation(
    recovery.tryAutoReload,
  );
  const logs = spyOn(console, "error").mockImplementation(() => {});
  try {
    const view = renderDaily("/daily/12");
    const error = new Error("Failed to fetch dynamically imported module");
    const event = new Event("vite:preloadError", { cancelable: true });
    Object.assign(event, { payload: error });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    request("12").reject(error);
    await waitFor(() => view.querySelector('[role="alert"]'));
    expect(view.textContent).toContain(preloadRecoveryMessage);
    expect(reload).toHaveBeenCalledTimes(1);
  } finally {
    stop();
    automatic.mockRestore();
    logs.mockRestore();
  }
});

test("game パラメータは完了済みの問題も最初に開き、不正な値は無視する", async () => {
  const view = renderDaily("/daily?game=reversi");
  request("today").respond(round());
  await waitFor(() => view.querySelector('[aria-label="リバーシ"][aria-pressed="true"]'));
  expect(view.querySelector('[aria-label="リバーシ"][aria-pressed="true"]')).not.toBeNull();
});

test("回数指定でも完了済みの指定ゲームを開く", async () => {
  const now = Date.now();
  const results = Object.fromEntries(
    dailyPuzzleTabs.map(([game]) => [game, { result: "cleared", finishedAtMs: now }]),
  );
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({ 12: { date: todaysDate(), started: [], results } }),
  );
  const view = renderDaily("/daily/12?game=reversi");
  request("12").respond(round());
  await waitFor(() => view.querySelector('[aria-label="リバーシ（クリア）"][aria-pressed="true"]'));
  expect(view.textContent).toContain("結果に戻る");
});

test("不正な game パラメータは無視する", async () => {
  const view = renderDaily("/daily?game=four-reversi");
  request("today").respond(round());
  await waitFor(() => view.querySelector('[aria-label="将棋"][aria-pressed="true"]'));
  expect(view.querySelector('[aria-label="将棋"][aria-pressed="true"]')).not.toBeNull();
});
