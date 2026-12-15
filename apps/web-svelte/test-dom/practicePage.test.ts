/// <reference types="@sveltejs/kit" />
import { afterEach, beforeEach, expect, test, spyOn, mock } from "bun:test";
import { mount, unmount, flushSync } from "svelte";
import { mockKit } from "./kit.ts";
import type { PracticeGame } from "../src/params/practiceGame.ts";

const origin = "https://tetraboard.net";
const page = { url: new URL(origin), state: {} };
type Navigation = ({ type: "goto" } | { type: "popstate"; delta: number }) & {
  to: { url: URL };
  from: { url: URL };
  cancel: () => void;
};
let before: ((event: Navigation) => void) | undefined;
let after: (event: { type: "enter" | "goto" | "popstate" }) => void;
const goto = mock(async (path: string | URL, opts?: { state?: object }) => {
  const url = new URL(path, origin);
  let cancelled = false;
  before?.({
    type: "goto",
    from: { url: page.url },
    to: { url },
    cancel: () => (cancelled = true),
  });
  if (cancelled) return;
  page.url = url;
  page.state = opts?.state ?? {};
});
mockKit(page, {
  goto,
  beforeNavigate: (cb: typeof before) => (before = cb),
  afterNavigate: (cb: typeof after) => (after = cb),
});
const { default: Dialog } = await import("../src/lib/components/lobby/PracticeLevelDialog.svelte");
let target: HTMLDivElement;
let component: ReturnType<typeof mount>;
const key = "tetraboard:practice:gomoku";
beforeEach(() => {
  // 新しい文書での初回表示を再現するため、ページのモジュール状態をテストごとに初期化します。
  delete require.cache[
    require.resolve("../src/routes/games/[gameId=practiceGame]/practice/+page.svelte")
  ];
  target = document.createElement("div");
  document.body.append(target);
  spyOn(Element.prototype, "animate").mockImplementation(() => ({ cancel() {} }) as Animation);
  spyOn(Math, "random").mockReturnValue(0.9);
  spyOn(navigator, "sendBeacon").mockReturnValue(true);
  before = undefined;
  page.state = {};
  goto.mockClear();
});
afterEach(async () => {
  await unmount(component);
  target.remove();
  mock.restore();
  for (const game of ["gomoku", "reversi", "four-reversi", "four-gomoku", "shogi"]) {
    sessionStorage.removeItem("tetraboard:practice:" + game);
    sessionStorage.removeItem("tetraboard:practice-options:" + game);
  }
});
function button(name: string, root: ParentNode = target) {
  const element = [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
  if (!element) throw new Error(name + " がありません " + target.textContent);
  return element;
}
function click(name: string, root?: ParentNode) {
  button(name, root).click();
  flushSync();
}
async function waitFor(predicate: () => boolean) {
  for (let i = 0; i < 150 && !predicate(); i++) await Bun.sleep(10);
  expect(predicate()).toBe(true);
}
async function show(game: PracticeGame, type: "enter" | "goto" | "popstate") {
  page.url = new URL("/games/" + game + "/practice", origin);
  const { default: Page } =
    await import("../src/routes/games/[gameId=practiceGame]/practice/+page.svelte");
  component = mount(Page, {
    target,
    props: {
      params: { gameId: game },
      data: { origin, indexable: true, passThroughRouteIds: [], shell: { ownMain: true } },
    },
  });
  after({ type });
  flushSync();
  await waitFor(() => !!target.querySelector('[aria-label="対局状況"]'));
}
test("再読み込みのときだけ同じ局面を復元し、戻る操作では履歴の設定を使わない", async () => {
  const saved = {
    id: crypto.randomUUID(),
    players: { black: crypto.randomUUID(), white: crypto.randomUUID() },
    level: 2,
    mode: "singles",
    humanSide: "black",
    entry: "lobby",
    startedAtMs: 123,
    endReported: false,
    moves: [
      { x: 7, y: 7 },
      { x: 6, y: 7 },
    ],
    version: 3,
  };
  sessionStorage.setItem(key, JSON.stringify(saved));
  spyOn(performance, "getEntriesByType").mockReturnValue([
    { type: "reload", name: origin + "/games/gomoku/practice/" } as PerformanceNavigationTiming,
  ]);
  await show("gomoku", "enter");
  expect(target.querySelector('[aria-label="H8 黒"]')).not.toBeNull();
  expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual(saved);
  await unmount(component);
  page.state = { entry: "lobby", level: 2, mode: "singles" };
  await show("gomoku", "popstate");
  expect(JSON.parse(sessionStorage.getItem(key)!)).toMatchObject({
    level: 1,
    entry: "direct",
    moves: [],
  });
});
test("ロビーのLv2で始め、着手中は投了できず、CPUの着手後に投了して棋譜を再生し再戦する", async () => {
  component = mount(Dialog, { target, props: { game: "gomoku", onclose: () => {} } });
  flushSync();
  target.querySelector<HTMLInputElement>('input[value="2"]')!.click();
  flushSync();
  click("対局を始める");
  expect(goto).toHaveBeenCalledWith("/games/gomoku/practice", {
    state: { entry: "lobby", level: 2, mode: "singles" },
  });
  await unmount(component);
  await show("gomoku", "goto");
  expect(target.textContent).toContain("あなたの番です。");
  expect(JSON.parse(sessionStorage.getItem(key)!)).toMatchObject({ level: 2, entry: "lobby" });
  target.querySelector<HTMLButtonElement>('[aria-label="H8 空点"]')!.click();
  flushSync();
  expect(button("投了").disabled).toBe(true);
  expect(target.textContent).toContain("CPU Lv2の番です。");
  await waitFor(() => !button("投了").disabled);
  expect(JSON.parse(sessionStorage.getItem(key)!).moves).toHaveLength(2);
  click("投了");
  click("投了する");
  expect(target.querySelector("dialog")?.textContent).toContain("敗北");
  target.querySelector("dialog")!.close();
  await waitFor(() => !target.querySelector("dialog"));
  if (!target.querySelector('[aria-label="棋譜"]')) click("棋譜");
  target.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ戻る"]')!.click();
  flushSync();
  expect(target.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ進む"]')!.disabled).toBe(
    false,
  );
  click("対局結果");
  click("Lv1");
  click("もう一局");
  expect(JSON.parse(sessionStorage.getItem(key)!)).toMatchObject({
    entry: "rematch",
    level: 1,
    moves: [],
  });
});
test("リバーシのやり直しでレベルを変更し、退室のキャンセルでは保存を保ち、確定すると消す", async () => {
  const native = window.matchMedia.bind(window);
  spyOn(window, "matchMedia").mockImplementation((query) => {
    const media = native(query);
    Object.defineProperty(media, "matches", { value: query.includes("max-width") });
    return media;
  });
  await show("reversi", "enter");
  expect(target.querySelectorAll('[role="tab"]')).toHaveLength(2);
  expect(target.querySelectorAll('[aria-label*="置けます"]')).toHaveLength(4);
  click("やり直す");
  click("Lv2");
  click("やり直す", target.querySelector("dialog")!);
  const storage = "tetraboard:practice:reversi";
  const saved = sessionStorage.getItem(storage)!;
  expect(JSON.parse(saved)).toMatchObject({ level: 2, entry: "restart" });
  click("ルーム");
  expect(target.querySelector("dl")?.textContent).toContain("CPU Lv2");
  expect(target.querySelector("dl")?.textContent).not.toContain("持ち時間");
  expect(target.querySelector('[role="tab"]')?.textContent).toContain("手番");
  target.querySelector<HTMLButtonElement>('[aria-label="表示・サウンド設定"]')!.click();
  await waitFor(() => !!target.querySelector("dialog[open]"));
  expect(target.querySelector("dialog")?.textContent).toContain("効果音");
  expect(target.querySelector("dialog")?.textContent).not.toContain("スタンプ");
  target.querySelector("dialog")!.close();
  await waitFor(() => !target.querySelector("dialog"));
  click("退室");
  expect(target.querySelector("dialog")?.textContent).toContain("退室しますか？");
  click("キャンセル");
  expect(sessionStorage.getItem(storage)).toBe(saved);
  expect(page.url.pathname).toBe("/games/reversi/practice");
  click("退室");
  click("退室する");
  expect(sessionStorage.getItem(storage)).toBeNull();
  expect(page.url.pathname).toBe("/games/reversi");
});

test("対局中にブラウザーで戻ると確認し、承認後に元の移動量で履歴を戻す", async () => {
  await show("gomoku", "enter");
  const cancel = mock(() => {});
  const go = spyOn(window.history, "go").mockImplementation(() => {});
  before!({
    type: "popstate",
    delta: -2,
    from: { url: page.url },
    to: { url: new URL(origin) },
    cancel,
  });
  flushSync();
  expect(cancel).toHaveBeenCalled();
  expect(go).not.toHaveBeenCalled();
  click("退室する");
  expect(go).toHaveBeenCalledWith(-2);
  expect(sessionStorage.getItem(key)).toBeNull();
});

test("リバーシの直接入室では履歴のLv2を無視し、投了後は結果から再戦できる", async () => {
  page.state = { entry: "lobby", level: 2, mode: "singles" };
  await show("reversi", "enter");
  expect(target.querySelector("dl")?.textContent).toContain("CPU Lv1");
  click("投了");
  click("投了する");
  expect(target.querySelector("dialog")?.textContent).toContain(
    "投了・退室・時間切れ・通信切れにより終局しました。",
  );
  click("もう一局");
  expect(target.querySelectorAll('[aria-label*="置けます"]')).toHaveLength(4);
});

for (const game of ["gomoku", "reversi"] as const) {
  test(`${game} で CPU が先手でも本人のカードを DOM の先頭に置く`, async () => {
    spyOn(Math, "random").mockReturnValue(0.1);
    await show(game, "enter");
    const cards = target.querySelectorAll('[data-testid="player-card"]');
    expect([...cards].map((card) => card.getAttribute("aria-label"))).toEqual([
      expect.stringMatching(/、あなた$/),
      "CPU Lv1、手番",
    ]);
  });
}

test("練習のチャット欄は見出しと説明をカード直下に並べる", async () => {
  const media = window.matchMedia("(min-width: 768px)");
  Object.defineProperty(media, "matches", { value: true });
  spyOn(window, "matchMedia").mockReturnValue(media);
  await show("gomoku", "enter");
  const chat = target.querySelector('section[aria-label="チャット"]');
  expect(chat?.querySelector(".card > h2 + p")?.textContent?.trim()).toBe(
    "練習対局ではチャットを使えません。",
  );
});

for (const game of ["four-gomoku", "four-reversi"] as const) {
  test(
    game + " のロビーからダブルスで入り、投了後にシングルスで再戦し、やり直しでも条件を変える",
    async () => {
      const saved = () => JSON.parse(sessionStorage.getItem("tetraboard:practice:" + game)!);
      component = mount(Dialog, { target, props: { game, onclose: () => {} } });
      flushSync();
      for (const value of ["doubles", "2"]) {
        target.querySelector<HTMLInputElement>(`input[value="${value}"]`)!.click();
        flushSync();
      }
      click("対局を始める");
      const options = { entry: "lobby", mode: "doubles", level: 2 };
      expect(goto).toHaveBeenCalledWith("/games/" + game + "/practice", { state: options });
      await unmount(component);
      await show(game, "goto");
      expect(saved()).toMatchObject(options);
      expect(target.querySelectorAll('[data-testid="player-card"]')).toHaveLength(4);
      click("投了");
      click("投了する");
      const result = target.querySelector('[aria-label="対局結果の詳細"]')!;
      expect(result.textContent).toContain("白・青チーム");
      expect(result.textContent).toContain("勝利");
      expect(result.textContent).not.toContain("持ち時間");
      expect(button("ダブルス").getAttribute("aria-pressed")).toBe("true");
      click("シングルス");
      click("Lv1");
      click("もう一局");
      expect(saved()).toMatchObject({ entry: "rematch", level: 1, mode: "singles" });
      click("やり直す");
      click("ダブルス");
      click("Lv2");
      click("やり直す", target.querySelector("dialog")!);
      expect(saved()).toMatchObject({ entry: "restart", level: 2, mode: "doubles" });
    },
  );

  test(game + " の順位確定後は操作を止め、CPU の失敗時に残りの対局を再試行できる", async () => {
    await show(game, "enter");
    let fail!: () => void;
    spyOn(Worker.prototype, "postMessage").mockImplementationOnce(function (this: Worker, request) {
      fail = () =>
        this.onmessage?.(new MessageEvent("message", { data: { ...request, finished: null } }));
    });
    click("投了");
    click("投了する");
    expect(target.textContent).toContain("残りの対局を進めています…");
    expect(target.textContent).not.toContain("の番です。");
    expect(target.textContent).not.toContain("やり直す");
    expect(target.querySelector('button[aria-label="表示・サウンド設定"]:enabled')).toBeNull();
    expect(
      target.querySelector(
        'button[aria-label*="空点"]:enabled,button[aria-label*="置けます"]:enabled',
      ),
    ).toBeNull();
    fail();
    await waitFor(() => !!target.querySelector('[role="alert"]'));
    click("再試行");
    await waitFor(() => !!target.querySelector('[aria-label="対局結果の詳細"]'));
    const result = target.querySelector('[aria-label="対局結果の詳細"]')!;
    expect(result.textContent).toContain("4位");
    expect(result.querySelectorAll("li")).toHaveLength(4);
    expect(
      JSON.parse(sessionStorage.getItem("tetraboard:practice:" + game)!).moves.length,
    ).toBeGreaterThan(1);
  });
}
test("四人五目並べの着手後に再読み込みすると、同じ対局のCPUの手番を再開する", async () => {
  const { default: View } =
    await import("../src/lib/components/practice/FourGomokuPracticeView.svelte");
  await show("four-gomoku", "enter");
  const saved = () => JSON.parse(sessionStorage.getItem("tetraboard:practice:four-gomoku")!);
  expect(target.textContent).toContain("あなたの番です。");
  target.querySelector<HTMLButtonElement>('[aria-label="H8 空点"]')!.click();
  flushSync();
  const snapshot = saved();
  expect(snapshot.moves).toHaveLength(1);
  await unmount(component);
  component = mount(View, { target, props: { resume: true, options: null } });
  await waitFor(() => !!target.querySelector('[aria-label="H8 黒"]'));
  expect(saved()).toEqual(snapshot);
  expect(button("投了").disabled).toBe(true);
  expect(target.textContent).toContain("CPU Lv1の番です。");
  await waitFor(() => saved().moves.length === 2);
});

test("四人五目並べの五連完成後は残りの着手音を鳴らさず終局し、棋譜をたどれる", async () => {
  const { default: View } =
    await import("../src/lib/components/practice/FourGomokuPracticeView.svelte");
  const { roomSounds } = await import("../src/lib/client/roomSounds.ts");
  const play = spyOn(roomSounds, "play");
  const moves = [0, 1, 2, 3].flatMap((x) => [0, 1, 2, 3].map((y) => ({ x, y })));
  sessionStorage.setItem(
    "tetraboard:practice:four-gomoku",
    JSON.stringify({
      id: crypto.randomUUID(),
      players: Object.fromEntries(
        ["black", "white", "red", "blue"].map((color) => [color, crypto.randomUUID()]),
      ),
      version: 3,
      level: 2,
      mode: "singles",
      humanSide: "black",
      startedAtMs: 123,
      entry: "lobby",
      endReported: false,
      moves,
    }),
  );
  component = mount(View, { target, props: { resume: true, options: null } });
  await waitFor(() => !!target.querySelector('[aria-label="E1 空点"]'));
  target.querySelector<HTMLButtonElement>('[aria-label="E1 空点"]')!.click();
  flushSync();
  expect(target.textContent).toContain("残りの対局を進めています…");
  await waitFor(() => !!target.querySelector('[aria-label="対局結果の詳細"]'));
  expect(play.mock.calls).toEqual([[["put"]], [["end"]]]);
  const first = target.querySelector('[aria-label="対局結果の詳細"] li')!;
  expect(first.textContent).toContain("1位");
  expect(first.textContent).toContain("五連完成");
  target.querySelector("dialog")!.close();
  await waitFor(() => !target.querySelector("dialog"));
  if (!target.querySelector('[aria-label="棋譜"]')) click("棋譜");
  target.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ戻る"]')!.click();
  flushSync();
  expect(target.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ進む"]')!.disabled).toBe(
    false,
  );
});

test("四人リバーシのダブルスを復元し、本人の着手を保存してCPUに手番を渡す", async () => {
  const { default: View } =
    await import("../src/lib/components/practice/FourReversiPracticeView.svelte");
  page.state = { entry: "lobby", level: 1, mode: "doubles" };
  await show("four-reversi", "goto");
  const saved = () => JSON.parse(sessionStorage.getItem("tetraboard:practice:four-reversi")!);
  target.querySelector<HTMLButtonElement>('[aria-label*="置けます"]')!.click();
  flushSync();
  const snapshot = saved();
  expect(snapshot.moves).toHaveLength(1);
  await unmount(component);
  component = mount(View, { target, props: { resume: true, options: null } });
  await waitFor(() => !!target.querySelector('[aria-label*="直前の手"]'));
  expect(saved()).toEqual(snapshot);
  expect(target.textContent).toContain("ダブルス");
  expect(button("投了").disabled).toBe(true);
  await waitFor(() => saved().moves.length === 2);
});

test("将棋は本人の手番で入玉宣言を確認し、不成立なら敗北して棋譜に残る", async () => {
  await show("shogi", "enter");
  click("入玉宣言");
  expect(target.querySelector("dialog")?.textContent).toContain(
    "条件を満たさない宣言は敗北になります。",
  );
  click("キャンセル");
  click("入玉宣言");
  click("宣言する");
  const result = target.querySelector('[aria-label="対局結果の詳細"]')!;
  expect(result.textContent).toContain("入玉宣言の条件不成立");
  const saved = JSON.parse(sessionStorage.getItem("tetraboard:practice:shogi")!);
  const self = result.querySelector(`[data-player-id="${saved.players[saved.humanSide]}"]`);
  expect(self?.closest("li")?.textContent).toContain("敗北");
  target.querySelector("dialog")!.close();
  await waitFor(() => !target.querySelector("dialog"));
  if (!target.querySelector('[aria-label="棋譜"]')) click("棋譜");
  await waitFor(() => !!target.querySelector('[aria-label="棋譜"]'));
  expect(target.querySelector('[aria-label="棋譜"]')?.textContent).toContain("入玉宣言");
  target.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ戻る"]')!.click();
  flushSync();
  expect(target.textContent).toContain("開始局面");
});

for (const [canPlay, moveNumber, visible] of [
  [true, 499, true],
  [true, 500, false],
  [false, 499, false],
] as const) {
  test(`将棋の入玉宣言は${moveNumber}手で${canPlay ? "本人" : "CPU"}の手番なら${visible ? "表示する" : "表示しない"}`, async () => {
    const { default: Declaration } =
      await import("../src/lib/components/room/ShogiDeclarationDialog.svelte");
    component = mount(Declaration, { target, props: { canPlay, moveNumber, onDeclare() {} } });
    flushSync();
    expect(target.textContent?.includes("入玉宣言")).toBe(visible);
  });
}

test("将棋は再読み込みで角交換前の局面と成り選択を復元し、持ち駒を打って投了後に再戦できる", async () => {
  const { default: View } = await import("../src/lib/components/practice/ShogiPracticeView.svelte");
  const storage = "tetraboard:practice:shogi";
  const saved = () => JSON.parse(sessionStorage.getItem(storage)!);
  const move = (side: string, x: number, y: number, to: number) => ({
    type: "action",
    side,
    action: { type: "movePiece", from: { x, y }, to: { x, y: to }, promote: false },
  });
  const id = crypto.randomUUID();
  const players = { south: crypto.randomUUID(), north: crypto.randomUUID() };
  sessionStorage.setItem(
    storage,
    JSON.stringify({
      id,
      players,
      version: 3,
      level: 1,
      mode: "singles",
      humanSide: "south",
      startedAtMs: 123,
      entry: "lobby",
      endReported: false,
      events: [move("south", 2, 6, 5), move("north", 6, 2, 3)],
    }),
  );
  const resume = () => mount(View, { target, props: { resume: true, options: null } });
  function square(name: string) {
    target.querySelector<HTMLButtonElement>(`[data-square="${name}"]`)!.click();
    flushSync();
  }
  try {
    component = resume();
    await waitFor(() => !!target.querySelector('[data-square="G4"][data-last-move="to"]'));
    square("B8");
    square("H2");
    expect(document.querySelector('[aria-label="成らない"]')).not.toBeNull();
    await unmount(component);
    component = resume();
    await waitFor(() => !!document.querySelector('[aria-label="成る"]'));
    document.querySelector<HTMLButtonElement>('[aria-label="成る"]')!.click();
    flushSync();
    expect(saved().events[2].action.promote).toBe(true);
    expect(target.textContent).toContain("CPU Lv1の番です。");
    expect(target.textContent).not.toContain("入玉宣言");
    expect(button("投了").disabled).toBe(true);
    await waitFor(() => !button("投了").disabled);
    target
      .querySelector<HTMLButtonElement>('[data-side="south"] [data-hand-kind="bishop"]')!
      .click();
    flushSync();
    square("E5");
    expect(saved().events[4].action).toEqual({
      type: "dropPiece",
      pieceKind: "bishop",
      to: { x: 4, y: 4 },
    });
    await waitFor(() => !button("投了").disabled);
    click("投了");
    click("投了する");
    expect(target.querySelector('[aria-label="対局結果の詳細"]')?.textContent).toContain("投了");
    click("Lv2");
    click("もう一局");
    expect(saved()).toMatchObject({ level: 2, entry: "rematch", events: [] });
  } finally {
    sessionStorage.removeItem(`tetraboard:shogi-promotion:${id}:${players.south}`);
  }
});
