import { expect, test } from "bun:test";
import { dailyPuzzleDate } from "@tetraboard/daily-puzzle/schedule";
import {
  fourShogiPuzzle,
  gomokuPuzzle,
  reversiPuzzle,
  shogiPuzzle,
} from "@tetraboard/daily-puzzle/samples";
import DailyPuzzleCard from "../src/features/dailyPuzzle/DailyPuzzleCard";
import DailyPuzzleLobbyLink from "../src/features/dailyPuzzle/DailyPuzzleLobbyLink";
import { LobbyGameTitle } from "../src/features/lobby/LobbyGameTitle";
import { dailyPuzzleStorageKey } from "../src/features/dailyPuzzle/dailyPuzzleRecord";
import { profile } from "../test/fixtures/account";
import { flush, render, requests, wrap } from "./harness";

const date = () => dailyPuzzleDate(Date.now());
const puzzles = [shogiPuzzle, fourShogiPuzzle, reversiPuzzle, gomokuPuzzle].map((puzzle) => ({
  game: puzzle.game,
  puzzle,
}));
const record = { results: [], streak: 3, longestStreak: 3, clearedCount: 0, finishedCount: 0 };
const response = (account = false) => ({
  number: 12,
  date: date(),
  puzzles,
  record: account ? record : null,
});
function reply(value: unknown, status = 200) {
  requests.findLast(({ url }) => url === "/api/daily-puzzles/today")!.respond(value, status);
}

test("ホームカードは404では表示せず、成功時に正式名と開始リンクを表示する", async () => {
  const view = render(wrap()(<DailyPuzzleCard />));
  reply(null, 404);
  await flush();
  expect(view.textContent).toBe("");
});

test("ホームカードは端末の進捗と連続日数を表示する", async () => {
  const now = Date.now();
  const results = Object.fromEntries(
    puzzles.map(({ game }) => [game, { result: "cleared", finishedAtMs: now }]),
  );
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({ 12: { date: date(), started: [], results } }),
  );
  const view = render(wrap()(<DailyPuzzleCard />));
  reply(response());
  await flush();
  expect(view.textContent).toContain("今日のパズル #12");
  for (const name of ["将棋", "四人将棋", "リバーシ", "五目並べ"])
    expect(view.textContent).toContain(name);
  expect(view.textContent).toContain("4問中4問 終えた");
  expect(view.textContent).toContain("連続1日");
  expect(view.querySelector('a[href="/daily"]')?.textContent).toBe("結果を見る");
});

test("ホームカードは開始前と途中の文言、およびアカウントの記録を使う", async () => {
  const view = render(wrap(profile)(<DailyPuzzleCard />));
  reply(response(true));
  await flush();
  expect(view.textContent).toContain("連続3日");
  expect(view.querySelector('a[href="/daily"]')?.textContent).toBe("解く");
});

test("アカウントの結果と未送信の端末結果を表示する", async () => {
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({
      12: {
        date: date(),
        started: [],
        results: { reversi: { result: "gave_up", finishedAtMs: Date.now() } },
      },
    }),
  );
  const view = render(wrap(profile)(<DailyPuzzleCard />));
  reply({
    ...response(true),
    record: { ...record, results: [{ game: "shogi", result: "cleared" }] },
  });
  await flush();
  expect(view.textContent).toContain("4問中2問 終えた");
  expect(view.querySelector('svg[aria-label="クリア"]')).not.toBeNull();
  expect(view.querySelector('svg[aria-label="降参"]')).not.toBeNull();
  expect(view.querySelector('a[href="/daily"]')?.textContent).toBe("続きを解く");
});

test("ホームカードは開始済みなら続きを案内する", async () => {
  localStorage.setItem(
    dailyPuzzleStorageKey,
    JSON.stringify({ 12: { date: date(), started: ["reversi"], results: {} } }),
  );
  const view = render(wrap()(<DailyPuzzleCard />));
  reply(response());
  await flush();
  expect(view.querySelector('a[href="/daily"]')?.textContent).toBe("続きを解く");
});

test("ゲームロビーの入口は配信対象だけに表示する", async () => {
  for (const game of ["shogi", "four-shogi", "reversi", "gomoku"] as const) {
    const view = render(wrap()(<DailyPuzzleLobbyLink game={game} />));
    reply(response());
    await flush();
    expect(view.querySelector(`a[href="/daily?game=${game}"]`)?.textContent).toContain(
      "今日のパズル",
    );
  }
  for (const game of ["four-reversi", "four-gomoku"] as const) {
    const view = render(wrap()(<DailyPuzzleLobbyLink game={game} />));
    expect(view.textContent).toBe("");
  }
  const view = render(wrap()(<DailyPuzzleLobbyLink game="shogi" />));
  reply(null, 404);
  await flush();
  expect(view.textContent).toBe("");
});

test("入口がないロビーでも遊び方は見出し横のグリッド内に置く", async () => {
  const view = render(wrap()(<LobbyGameTitle game="four-reversi" onRules={() => {}} />));
  await flush();
  const button = [...view.querySelectorAll("button")].find((node) =>
    node.textContent?.includes("遊び方"),
  )!;
  const wrapper = button.parentElement!;
  expect(wrapper.parentElement?.querySelector("h1")?.textContent).toBe("四人リバーシ");
  expect(wrapper.className).toContain("[@media(max-width:767px)]:justify-self-start");
  expect(wrapper.className).not.toContain("[@media(max-width:767px)]:col-span-2");
  expect(button.className).toContain("[@media(max-width:767px)]:min-h-11");
  expect(view.textContent).not.toContain("今日のパズル");
  expect(requests.some(({ url }) => url === "/api/daily-puzzles/today")).toBe(false);
});
