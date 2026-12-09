import { expect, test } from "bun:test";
import type { KpiReport } from "@tetraboard/protocol";
import { MemoryRouter } from "react-router";
import { Kpi } from "../src/Kpi";
import { AdminApp } from "../src/AdminApp";
import { ThemeProvider } from "../src/components/ThemeProvider";
import { act, clock, enter, flush, press, render, requests } from "../../web/test-dom/support";

const stockPath = "/api/admin/daily-puzzles/stock";
const mainRequests = () => requests.filter(({ url }) => url !== stockPath);
const stockRequest = () => requests.find(({ url }) => url === stockPath)!;

function setNow(value = "2026-11-30T15:30:00Z") {
  clock.advance(Date.parse(value) - Date.now());
}
function report(overrides: Partial<KpiReport> = {}): KpiReport {
  return {
    from: "2026-11-02",
    to: "2026-12-01",
    computedAtMs: Date.now(),
    completedMatches: 1234,
    players: 567,
    weeklyActivePlayers: [
      ...Array.from({ length: 11 }, (_, index) => ({
        weekStart: new Date(Date.UTC(2026, 8, 14 + index * 7)).toISOString().slice(0, 10),
        players: 0,
        linked: 0,
        partial: false,
      })),
      { weekStart: "2026-11-30", players: 4, linked: 1, partial: true },
    ],
    replayWithin7Days: { numerator: 2, denominator: 8, rate: 0.25, observing: 3 },
    newRegistrations: 12,
    events: {
      visitingBrowsers: 20,
      matchStartRate: { numerator: 9, denominator: 20, rate: 0.45 },
      matchStartRateIncludingLocalCpu: { numerator: 12, denominator: 20, rate: 0.6 },
      localCpuMatches: {
        daily: [
          { date: "2026-11-30", breakdown: [] },
          {
            date: "2026-12-01",
            breakdown: [
              {
                game: "four-shogi",
                mode: "singles",
                entry: "top_button",
                cpuLevel: 1,
                started: 8,
                completed: 6,
              },
              {
                game: "four-shogi",
                mode: "singles",
                entry: "restart",
                cpuLevel: 1,
                started: 4,
                completed: 4,
              },
              {
                game: "four-shogi",
                mode: "singles",
                entry: "restart",
                cpuLevel: 2,
                started: 6,
                completed: 4,
              },
              {
                game: "four-shogi",
                mode: "doubles",
                entry: "restart",
                cpuLevel: 2,
                started: 2,
                completed: 1,
              },
              {
                game: "reversi",
                mode: "singles",
                entry: "lobby",
                cpuLevel: 1,
                started: 2,
                completed: 1,
              },
            ],
          },
        ],
        medianMoveCount: 24,
        medianDurationMs: 75_000,
      },
      tournamentCta: null,
      matchCompletionRate: { numerator: 0, denominator: 0, rate: null },
      humanMatchRate: { numerator: 3, denominator: 5, rate: 0.6 },
      acquisition: [
        {
          referrerClass: "social",
          utmSource: "test-source",
          utmMedium: "test-medium",
          utmCampaign: "test-campaign",
          device: "smartphone",
          visitingBrowsers: 10,
          participatingBrowsers: 4,
        },
        {
          referrerClass: "",
          utmSource: "",
          utmMedium: "",
          utmCampaign: "",
          device: "",
          visitingBrowsers: 0,
          participatingBrowsers: 0,
        },
      ],
      registration: [{ entry: "room-result", stage: "registered", flows: 6 }],
      matchmaking: [
        { stage: "matched", count: 4, waitingMs: { median: 1250, p90: 12500 } },
        { stage: "failed", count: 0, waitingMs: { median: null, p90: null } },
      ],
    },
    eventsUnavailableReason: null,
    sampling: "unknown",
    ...overrides,
  };
}
function card(view: HTMLElement, title: string) {
  return [...view.querySelectorAll("h2")].find((heading) => heading.textContent === title)!
    .parentElement!;
}
function period(view: HTMLElement, label: "開始日" | "終了日") {
  return view.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
}
function expectPeriod(view: HTMLElement, from: string, to: string) {
  expect(period(view, "開始日").value).toBe(from);
  expect(period(view, "終了日").value).toBe(to);
  expect(mainRequests().at(-1)!.url).toBe(`/api/admin/kpi?from=${from}&to=${to}`);
}

test.each([7, 6])(
  "デイリーパズルが残り %i 日のとき、7日未満だけ警告する",
  async (remainingDays) => {
    const view = render(<Kpi />);
    stockRequest().respond({ enabled: true, remainingDays, lastDate: "2026-12-17" });
    mainRequests()[0]!.respond(report());
    await flush();
    const label = `デイリーパズルの残り ${remainingDays} 日（最後は 2026-12-17）`;
    const banner = [...view.querySelectorAll("p")].find(({ textContent }) => textContent === label);
    expect(banner).toBeDefined();
    expect(banner!.classList.contains("text-destructive")).toBe(remainingDays < 7);
    expect(view.textContent!.indexOf(label)).toBeLessThan(view.textContent!.indexOf("完了対局数"));
  },
);

test("無効の場合は残り日数を表示せずKPIを表示する", async () => {
  const view = render(<Kpi />);
  stockRequest().respond({ enabled: false });
  mainRequests()[0]!.respond(report());
  await flush();
  expect(view.textContent).not.toContain("デイリーパズル");
  expect(card(view, "完了対局数").textContent).toContain("1,234");
});

test("残り日数の取得失敗を表示し、KPIを表示したまま再試行できる", async () => {
  const view = render(<Kpi />);
  stockRequest().respond({}, 503);
  mainRequests()[0]!.respond(report());
  await flush();
  expect(view.textContent).toContain("デイリーパズルの残り日数を取得できませんでした");
  expect(card(view, "完了対局数").textContent).toContain("1,234");
  press(view, "再試行");
  const retry = requests.filter(({ url }) => url === stockPath).at(-1)!;
  expect(retry).not.toBe(stockRequest());
  retry.respond({ enabled: true, remainingDays: 8, lastDate: "2026-12-18" });
  await flush();
  expect(view.textContent).toContain("デイリーパズルの残り 8 日");
  expect(view.textContent).not.toContain("デイリーパズルの残り日数を取得できませんでした");
});

test("日本時間の今日を含む30日で取得し、実数・割合・分母0・観測中の人数と各表を表示する", async () => {
  setNow();
  const view = render(<Kpi />);
  expectPeriod(view, "2026-11-02", "2026-12-01");
  expect(mainRequests()).toHaveLength(1);
  expect(mainRequests()[0]!.init.credentials).toBe("same-origin");
  expect(mainRequests()[0]!.init.cache).toBe("no-store");
  expect(view.querySelector('[role="status"]')?.textContent).toBe("KPIを取得中…");
  mainRequests()[0]!.respond(report());
  await flush();
  expect(view.querySelector('[role="status"]')).toBeNull();
  expect(card(view, "訪問ブラウザ数").querySelector("p")?.textContent).toBe("20");
  expect(card(view, "対局開始率").querySelector("p")?.textContent).toBe("45.0%（9 / 20）");
  expect(card(view, "対局開始率").querySelector("small")?.textContent).toBe("（9 / 20）");
  expect(card(view, "対局開始率（ローカルCPUを含む）").querySelector("p")?.textContent).toBe(
    "60.0%（12 / 20）",
  );
  expect(card(view, "対局完了率").querySelector("p")?.textContent).toBe("—（0 / 0）");
  expect(card(view, "完了対局数").querySelector("p")?.textContent).toBe("1,234");
  expect(card(view, "対局者数").querySelector("p")?.textContent).toBe("567");
  expect(card(view, "対人戦の割合").querySelector("p")?.textContent).toBe("60.0%（3 / 5）");
  expect(card(view, "7 日以内の再対局率").querySelector("p")?.textContent).toBe("25.0%（2 / 8）");
  expect(card(view, "7 日以内の再対局率").textContent).toContain("観測中 3 人");
  expect(card(view, "新規登録数").querySelector("p")?.textContent).toBe("12");
  const tables = [...view.querySelectorAll("table")].slice(2);
  expect(tables).toHaveLength(3);
  const cells = (table: HTMLTableElement, row = 0) =>
    [...table.querySelectorAll("tbody tr")[row]!.querySelectorAll("td")].map(
      (cell) => cell.textContent,
    );
  expect(cells(tables[0]!)).toEqual([
    "SNS・動画・配信",
    "test-source",
    "test-medium",
    "test-campaign",
    "スマートフォン",
    "10",
    "4",
  ]);
  expect(cells(tables[0]!, 1)).toEqual(["不明", "—", "—", "—", "不明", "0", "0"]);
  expect(cells(tables[1]!)).toEqual(["対局結果", "新規登録", "6"]);
  expect(cells(tables[2]!)).toEqual(["成立", "4", "1.3", "12.5"]);
  expect(cells(tables[2]!, 1)).toEqual(["失敗", "0", "—", "—"]);
  expect(tables[2]!.textContent).toContain("待ち時間の中央値（秒）");
  expect(tables[2]!.textContent).toContain("待ち時間の90パーセンタイル（秒）");
  expect(view.textContent).toContain("間引きの有無は確認できません");
  expect(view.textContent).toContain(
    "訪問数・ページビュー・表示速度は Cloudflare のダッシュボードの Web Analytics で確認します",
  );
  const link = view.querySelector('a[href="https://dash.cloudflare.com/"]')!;
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
});

test("ローカルCPU対局の日別の実数と完了率を、ゲーム・モード・入口・CPUレベルで絞り込む", async () => {
  const view = render(<Kpi />);
  mainRequests()[0]!.respond(report());
  await flush();
  const local = card(view, "ローカルCPU対局（日別）");
  const rows = () =>
    [...local.querySelectorAll("tbody tr")].map((row) =>
      [...row.querySelectorAll("td")].map((cell) => cell.textContent),
    );
  expect(local.textContent).toContain("手数 24 手");
  expect(local.textContent).toContain("対局時間 75 秒");
  expect(rows()).toEqual([
    ["2026-12-01", "22", "16", "72.7%"],
    ["2026-11-30", "0", "0", "—"],
  ]);
  const [game, mode, entry, level] = local.querySelectorAll("select");
  expect([...game!.options].map((option) => option.textContent)).toEqual([
    "すべて",
    "四人リバーシ",
    "四人将棋",
    "リバーシ",
    "将棋",
    "五目並べ",
    "四人五目並べ",
  ]);
  expect([...mode!.options].map((option) => option.textContent)).toEqual([
    "すべて",
    "シングルス",
    "ダブルス",
  ]);
  expect(entry!.querySelector('option[value="top_button"]')?.textContent).toBe(
    "トップのボタン（廃止）",
  );
  expect(entry!.querySelector('option[value="lobby"]')?.textContent).toBe("ゲームのロビー");
  const select = (input: HTMLSelectElement, value: string) =>
    act(() => {
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  select(game!, "reversi");
  expect(rows()[0]).toEqual(["2026-12-01", "2", "1", "50.0%"]);
  select(entry!, "restart");
  expect(rows()[0]).toEqual(["2026-12-01", "0", "0", "—"]);
  select(game!, "four-shogi");
  expect(rows()[0]).toEqual(["2026-12-01", "12", "9", "75.0%"]);
  select(mode!, "doubles");
  expect(rows()[0]).toEqual(["2026-12-01", "2", "1", "50.0%"]);
  select(mode!, "singles");
  expect(rows()[0]).toEqual(["2026-12-01", "10", "8", "80.0%"]);
  select(level!, "2");
  expect(rows()[0]).toEqual(["2026-12-01", "6", "4", "66.7%"]);
});

test("練習対局の取得だけが失敗したら、その計測を使う項目に取得失敗を表示する", async () => {
  const view = render(<Kpi />);
  const data = report();
  mainRequests()[0]!.respond({
    ...data,
    events: { ...data.events, localCpuMatches: null, matchStartRateIncludingLocalCpu: null },
  });
  await flush();
  const reason = "ローカルCPU対局の計測を取得できません。";
  const local = card(view, "ローカルCPU対局（日別）");
  expect(local.textContent).toContain(reason);
  expect(local.querySelector("table")).toBeNull();
  expect(card(view, "対局開始率（ローカルCPUを含む）").textContent).toContain(reason);
  expect(card(view, "対局開始率").textContent).toContain("45.0%（9 / 20）");
  expect(card(view, "訪問ブラウザ数").querySelector("p")?.textContent).toBe("20");
  expect(card(view, "新規登録数").querySelector("p")?.textContent).toBe("12");
});

test("大会への導線は置き場所ごとの実数・割合・観測中と、入口ごとのエントリー数を表示する", async () => {
  const view = render(<Kpi />);
  const data = report();
  const zero = { numerator: 0, denominator: 0, rate: null };
  const noReplay = {
    clicked: { ...zero, observing: 0 },
    viewedOnly: { ...zero, observing: 0 },
  };
  mainRequests()[0]!.respond({
    ...data,
    events: {
      ...data.events,
      tournamentCta: {
        placements: [
          {
            placement: "room_result",
            viewedBrowsers: 20,
            clickRate: { numerator: 5, denominator: 20, rate: 0.25 },
            replayWithin7Days: {
              clicked: { numerator: 2, denominator: 4, rate: 0.5, observing: 1 },
              viewedOnly: { numerator: 3, denominator: 12, rate: 0.25, observing: 3 },
            },
          },
          {
            placement: "practice_result",
            viewedBrowsers: 0,
            clickRate: zero,
            replayWithin7Days: noReplay,
          },
          {
            placement: "general_lobby",
            viewedBrowsers: 0,
            clickRate: zero,
            replayWithin7Days: noReplay,
          },
        ],
        entries: [
          { source: "room_result", count: 2 },
          { source: "practice_result", count: 0 },
          { source: "general_lobby", count: 3 },
          { source: "lobby", count: 10 },
          { source: "detail", count: 7 },
        ],
      },
    },
  });
  await flush();
  const rows = (title: string) =>
    [...card(view, title).querySelectorAll("tbody tr")].map((row) =>
      [...row.querySelectorAll("td")].map((cell) => cell.textContent),
    );
  expect(rows("大会への導線")).toEqual([
    [
      "オンラインの結果",
      "20",
      "25.0%（5 / 20）",
      "50.0%（2 / 4）観測中 1 ブラウザ",
      "25.0%（3 / 12）観測中 3 ブラウザ",
    ],
    [
      "練習対局の結果",
      "0",
      "—（0 / 0）",
      "—（0 / 0）観測中 0 ブラウザ",
      "—（0 / 0）観測中 0 ブラウザ",
    ],
    ["総合ロビー", "0", "—（0 / 0）", "—（0 / 0）観測中 0 ブラウザ", "—（0 / 0）観測中 0 ブラウザ"],
  ]);
  expect(rows("入口ごとの大会エントリー")).toEqual([
    ["オンラインの結果", "2"],
    ["練習対局の結果", "0"],
    ["総合ロビー", "3"],
    ["ゲームのロビー", "10"],
    ["大会詳細（ほか）", "7"],
  ]);
  expect(card(view, "入口ごとの大会エントリー").textContent).toContain(
    "エントリー数の正本は大会の管理画面です。",
  );
});

test("大会への導線の取得だけが失敗したら、その節に取得失敗を表示する", async () => {
  const view = render(<Kpi />);
  mainRequests()[0]!.respond(report());
  await flush();
  const cta = view.querySelector('section[aria-label="大会への導線"]')!;
  expect(cta.textContent).toContain("大会への導線の計測を取得できません。");
  expect(cta.querySelector("table")).toBeNull();
  expect(card(view, "対局開始率").textContent).toContain("45.0%（9 / 20）");
  expect(card(view, "ローカルCPU対局（日別）").querySelector("table")).not.toBeNull();
});

test("週次アクティブプレイヤーの実数・連携率・集計中を12週の表に表示する", async () => {
  setNow();
  const view = render(<Kpi />);
  mainRequests()[0]!.respond(report());
  await flush();

  const table = [...view.querySelectorAll("table")].find(
    (item) => item.caption?.textContent === "週次アクティブプレイヤー（12 週）",
  );
  expect(table).toBeDefined();
  expect([...table!.querySelectorAll("th")].map((cell) => cell.textContent)).toEqual([
    "週（月曜の日付）",
    "プレイヤー数",
    "連携済み",
    "連携率",
  ]);
  const rows = table!.querySelectorAll("tbody tr");
  expect(rows).toHaveLength(12);
  expect([...rows[10]!.querySelectorAll("td")].map((cell) => cell.textContent)).toEqual([
    "2026-11-23",
    "0",
    "0",
    "—",
  ]);
  expect([...rows[11]!.querySelectorAll("td")].map((cell) => cell.textContent)).toEqual([
    "2026-11-30 集計中",
    "4",
    "1",
    "25.0%",
  ]);
});

test("4つのプリセットで日本時間の期間を切り替え、その期間で再取得する", async () => {
  setNow();
  const view = render(<Kpi />);
  for (const [label, from, to] of [
    ["直近 7 日", "2026-11-25", "2026-12-01"],
    ["直近 30 日", "2026-11-02", "2026-12-01"],
    ["今月", "2026-12-01", "2026-12-01"],
    ["先月", "2026-11-01", "2026-11-30"],
  ]) {
    const previous = mainRequests().at(-1)!;
    const count = mainRequests().length;
    press(view, label!);
    expectPeriod(view, from!, to!);
    expect(mainRequests()).toHaveLength(count + 1);
    expect(previous.init.signal?.aborted).toBe(true);
    mainRequests().at(-1)!.respond(report({ from, to }));
    await flush();
    expect(card(view, "完了対局数").textContent).toContain("1,234");
  }
});

test("先月のプリセットは年をまたぐ場合と閏年の2月にも対応する", () => {
  for (const [now, from, to] of [
    ["2026-12-31T15:30:00Z", "2026-12-01", "2026-12-31"],
    ["2028-02-29T15:30:00Z", "2028-02-01", "2028-02-29"],
  ]) {
    setNow(now);
    const view = render(<Kpi />);
    press(view, "先月");
    expectPeriod(view, from!, to!);
  }
});

test("両端を含めて92日は取得でき、93日以上・逆転・空の日付では取得を止めて理由を示す", async () => {
  setNow();
  const view = render(<Kpi />);
  enter(period(view, "開始日"), "2026-09-01");
  expectPeriod(view, "2026-09-01", "2026-12-01");
  expect(mainRequests()).toHaveLength(2);
  mainRequests()
    .at(-1)!
    .respond(report({ from: "2026-09-01" }));
  await flush();
  enter(period(view, "開始日"), "2026-08-31");
  expect(mainRequests()).toHaveLength(2);
  expect(view.querySelector('[role="alert"]')?.textContent).toBe(
    "期間は開始日と終了日を含めて92日以内にしてください。",
  );
  expect(view.querySelector("h2")).toBeNull();
  expect(view.querySelector('[role="status"]')).toBeNull();
  enter(period(view, "開始日"), "2026-12-02");
  expect(view.querySelector('[role="alert"]')?.textContent).toBe(
    "開始日は終了日以前の日付を選択してください。",
  );
  expect(mainRequests()).toHaveLength(2);
  enter(period(view, "終了日"), "");
  expect(view.querySelector('[role="alert"]')?.textContent).toBe(
    "開始日と終了日を選択してください。",
  );
  expect(mainRequests()).toHaveLength(2);
  press(view, "直近 7 日");
  expectPeriod(view, "2026-11-25", "2026-12-01");
  expect(mainRequests()).toHaveLength(3);
  expect(view.querySelector('[role="alert"]')).toBeNull();
});

test("期間を変えたら以前の値を消し、不正な期間で中止した応答も表示しない", async () => {
  setNow();
  const view = render(<Kpi />);
  mainRequests()[0]!.respond(report());
  await flush();
  press(view, "直近 7 日");
  expect(view.querySelector("h2")).toBeNull();
  enter(period(view, "開始日"), "2026-01-01");
  expect(mainRequests()[1]!.init.signal?.aborted).toBe(true);
  mainRequests()[1]!.respond(report());
  await flush();
  expect(view.querySelector("h2")).toBeNull();
  expect(mainRequests()).toHaveLength(2);
});

test("イベントを取得できない場合は各該当箇所に理由を示し、業務テーブル由来の値を表示する", async () => {
  const view = render(<Kpi />);
  const reason = "利用状況イベントを取得できません。時間をおいて再試行してください。";
  mainRequests()[0]!.respond(
    report({
      events: null,
      eventsUnavailableReason: reason,
      newRegistrations: 999,
      sampling: false,
    }),
  );
  await flush();
  for (const title of [
    "訪問ブラウザ数",
    "対局開始率",
    "対局開始率（ローカルCPUを含む）",
    "ローカルCPU対局（日別）",
    "対局完了率",
    "対人戦の割合",
    "新規登録数",
    "流入元ごと",
    "登録の段階ごと",
    "マッチングの段階ごと",
    "大会への導線",
  ]) {
    expect(card(view, title).textContent).toContain(reason);
  }
  expect(card(view, "完了対局数").querySelector("p")?.textContent).toBe("1,234");
  expect(card(view, "対局者数").querySelector("p")?.textContent).toBe("567");
  expect(card(view, "7 日以内の再対局率").querySelector("p")?.textContent).toBe("25.0%（2 / 8）");
  expect(card(view, "7 日以内の再対局率").textContent).toContain("観測中 3 人");
  expect(view.querySelectorAll("table")).toHaveLength(1);
  expect(card(view, "週次アクティブプレイヤー（12 週）").querySelector("table")).not.toBeNull();
  expect(view.textContent).not.toContain("999");
  expect(view.textContent).not.toContain("test-source");
  expect(view.textContent).not.toContain("間引");
});

test("間引きがある場合は注意書きを表示し、空の表は記録が0件と示す", async () => {
  const view = render(<Kpi />);
  const data = report();
  mainRequests()[0]!.respond({
    ...data,
    sampling: true,
    events: { ...data.events, acquisition: [], registration: [], matchmaking: [] },
  });
  await flush();
  expect(view.textContent).toContain("一部のイベントが間引かれています");
  expect(view.textContent).not.toContain("間引きの有無は確認できません");
  for (const title of ["流入元ごと", "登録の段階ごと", "マッチングの段階ごと"]) {
    expect(card(view, title).textContent).toContain("該当する記録は0件です。");
  }
});

test("取得に失敗したら共通のエラー表示と再試行を使い、応答スキーマの不正も表示しない", async () => {
  const view = render(<Kpi />);
  mainRequests()[0]!.respond({}, 503);
  await flush();
  expect(view.querySelector('[role="alert"]')?.textContent).toBe(
    "取得できません。再試行してください。",
  );
  expect(view.querySelector("h2")).toBeNull();
  press(view, "再試行");
  expect(mainRequests()[1]!.url).toBe(mainRequests()[0]!.url);
  mainRequests()[1]!.respond({ ...report(), players: "不正な値" });
  await flush();
  expect(view.querySelector('[role="alert"]')).not.toBeNull();
  expect(view.querySelector("h2")).toBeNull();
  press(view, "再試行");
  mainRequests()[2]!.respond(report());
  await flush();
  expect(view.querySelector('[role="alert"]')).toBeNull();
  expect(card(view, "完了対局数").textContent).toContain("1,234");
});

function openKpi() {
  return render(
    <ThemeProvider>
      <MemoryRouter basename="/admin" initialEntries={["/admin/kpi"]}>
        <AdminApp />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

test.each([401, 403])(
  "残り日数の取得が %i のとき管理画面の認証エラーを表示する",
  async (status) => {
    const view = openKpi();
    mainRequests()[0]!.respond({ name: "管理者", username: null });
    await flush();
    clock.advance(500);
    await flush();
    mainRequests()[1]!.respond(report());
    await flush();
    expect(card(view, "対局者数").textContent).toContain("567");
    stockRequest().respond({ message: "ログイン状態を確認してください" }, status);
    await flush();
    expect(view.textContent).not.toContain("567");
    expect(view.textContent).toContain("ログイン状態を確認してください");
  },
);

test.each([undefined, "google_reauth_required"] as const)(
  "KPIの表示中に更新が403になったらデータを破棄し、再認証理由に応じて案内する (%s)",
  async (code) => {
    const view = openKpi();
    expect(mainRequests()).toHaveLength(1);
    expect(mainRequests()[0]!.url).toBe("/api/admin/session");
    await act(async () => {
      mainRequests()[0]!.respond({ name: "管理者", username: null });
      await import("../src/Kpi");
    });
    clock.advance(500);
    await flush();
    expect(mainRequests()).toHaveLength(2);
    expect(mainRequests()[1]!.url).toStartWith("/api/admin/kpi?");
    expect(view.querySelector('nav a[aria-current="page"]')?.textContent).toBe("KPI");
    mainRequests()[1]!.respond(report());
    await flush();
    expect(card(view, "対局者数").textContent).toContain("567");
    const { adminMutation } = await import("../src/api");
    const pending = adminMutation("/api/admin/lobby-chat", "POST", {
      action: "accepting",
      accepting: false,
    });
    await act(async () => {
      mainRequests()[2]!.respond({ message: "権限がありません", code }, 403);
      await expect(pending).rejects.toThrow();
    });
    await flush();
    expect(view.textContent).not.toContain("567");
    expect(view.querySelector("h2")).toBeNull();
    expect(view.querySelector('[role="alert"]')?.textContent).toBe("権限がありません");
    const login = [...view.querySelectorAll("a")].find(
      (link) => link.textContent === "Googleでログイン",
    );
    expect(login?.getAttribute("href")).toBe(
      code ? "/login?destination=admin&reauth=google" : undefined,
    );
  },
);

test.each([
  ["google_reauth_required", "/login?destination=admin&reauth=google"],
  [undefined, undefined],
] as const)("セッションの403で再認証の案内を区別する (%s)", async (code, loginUrl) => {
  const view = openKpi();
  mainRequests()[0]!.respond({ message: "管理画面を開けません", code }, 403);
  await flush();

  const login = [...view.querySelectorAll("a")].find(
    (link) => link.textContent === "Googleでログイン",
  );
  expect(login?.getAttribute("href")).toBe(loginUrl);
  expect(view.querySelector('[role="alert"]')?.textContent).toBe("管理画面を開けません");
  expect(mainRequests()).toHaveLength(1);
  expect(view.textContent?.includes("再試行")).toBe(!loginUrl);
});
