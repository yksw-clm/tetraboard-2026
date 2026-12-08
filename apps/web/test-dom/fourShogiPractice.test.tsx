import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { getLegalActions, type FourShogiAction } from "@tetraboard/four-shogi/game";
import { fourShogiPracticePath, gameCatalog, practiceRoutePath } from "@tetraboard/protocol/games";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AccountLayout } from "../src/features/account/AccountSession";
import { LocalCpuMatchLink } from "../src/features/lobby/LocalCpuMatchLink";
import { Component as PracticePage } from "../src/features/practice/PracticePage";
import FourShogiPracticeView from "../src/features/practice/FourShogiPracticeView";
import type { FourShogiCpuActionRequest } from "../src/features/practice/fourShogiCpuClient";
import { CpuChunkLoadError } from "../src/features/practice/cpuClient";
import * as storage from "../src/features/practice/fourShogiPracticeStorage";
import { fourShogiPractice } from "../src/features/practice/fourShogiPracticeGame";
import type { PracticeViewProps } from "../src/features/practice/practiceViews";
import { readPracticeMatch } from "../src/features/practice/fourShogiPracticeStorage";
import { practiceStorageKey } from "../src/features/practice/practiceStorage";
import { usePractice } from "../src/features/practice/usePractice";
import { ActiveTournamentProvider } from "../src/features/tournaments/ActiveTournamentProvider";
import { resetFunnelEventsForTest } from "../src/shared/funnelEvents";
import { localCpuMaxDurationMs } from "@tetraboard/protocol/funnel-events";
import { profile } from "../test/fixtures/account";
import { act, clock, denyStorage, flush, press, render, renderHook, requests } from "./harness";
import { installSocket, Socket } from "./socket";

const lobbyPath = gameCatalog["four-shogi"].lobbyPath;
const storageKey = practiceStorageKey("four-shogi");

const originalBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon");
let beacon: ReturnType<typeof mock<(url: string, body: Blob) => boolean>>;
beforeEach(() => {
  resetFunnelEventsForTest();
  beacon = mock((_url: string, _body: Blob) => true);
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: beacon });
});
afterEach(() => {
  if (originalBeacon) Object.defineProperty(navigator, "sendBeacon", originalBeacon);
  else Reflect.deleteProperty(navigator, "sendBeacon");
});

async function sent() {
  return Promise.all(
    beacon.mock.calls.map(async ([url, body]) => {
      expect(url).toBe("/api/funnel-events");
      return JSON.parse(await body.text()) as Record<string, unknown>;
    }),
  );
}

function fakeCpu() {
  const calls: {
    request: FourShogiCpuActionRequest;
    signal?: AbortSignal;
    resolve: (action: FourShogiAction | null) => void;
    reject: (reason: unknown) => void;
  }[] = [];
  const create = () => ({
    chooseCpuAction: (request: FourShogiCpuActionRequest, signal?: AbortSignal) =>
      new Promise<FourShogiAction | null>((resolve, reject) => {
        calls.push({ request, signal, resolve, reject });
      }),
    dispose() {},
  });
  async function answer(index: number) {
    const call = calls[index]!;
    await act(async () => call.resolve(getLegalActions(call.request.state)[0]!));
  }
  return { calls, create, answer };
}

function useFourShogiPractice(
  props: PracticeViewProps,
  client: ReturnType<typeof fakeCpu>["create"],
) {
  return usePractice(props, fourShogiPractice, storage, client);
}

function renderPractice(resume = false) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <ActiveTournamentProvider>
            <AccountLayout />
          </ActiveTournamentProvider>
        ),
        children: [
          { path: fourShogiPracticePath, element: <FourShogiPracticeView resume={resume} /> },
          { path: "/", element: <p>トップ</p> },
          { path: lobbyPath, element: <p>四人将棋ロビー</p> },
          { path: "/login", element: <p>ログイン画面</p> },
        ],
      },
    ],
    { initialEntries: ["/", fourShogiPracticePath], initialIndex: 1 },
  );
  const view = render(<RouterProvider router={router} />);
  return { router, view };
}

function dialog() {
  const node = document.querySelector<HTMLElement>('[role="dialog"]');
  if (!node) throw new Error("ダイアログがありません。");
  return node;
}

test("CPUは1秒以上待ち、人間の着手を拒否する間は遅いCPUの結果も待つ", async () => {
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  const cpu = fakeCpu();
  try {
    const hook = renderHook(() => useFourShogiPractice({ resume: false }, cpu.create), undefined);
    expect(hook.current!.match.level).toBe(1);
    expect(hook.current!.canPlay).toBe(true);
    expect(cpu.calls).toHaveLength(0);
    act(() => hook.current!.handleAction(getLegalActions(hook.current!.match.state)[0]!));
    expect(hook.current!.canPlay).toBe(false);
    expect(hook.current!.handleAction(getLegalActions(hook.current!.match.state)[0]!)).toBe(false);
    await cpu.answer(0);
    clock.advance(999);
    expect(hook.current!.match.state.moveNumber).toBe(1);
    clock.advance(1);
    expect(hook.current!.match.state.moveNumber).toBe(2);
    clock.advance(2000);
    expect(hook.current!.match.state.moveNumber).toBe(2);
    await cpu.answer(1);
    clock.advance(0);
    expect(hook.current!.match.state.moveNumber).toBe(3);
  } finally {
    random.mockRestore();
  }
});

test("中止を破棄し、現局のnullとエラーは再試行できる", async () => {
  const random = spyOn(Math, "random").mockReturnValue(0);
  const cpu = fakeCpu();
  try {
    const hook = renderHook(() => useFourShogiPractice({ resume: false }, cpu.create), undefined);
    const oldId = hook.current!.match.id;
    act(() => hook.current!.start(2, "singles", "restart"));
    expect(hook.current!.match.id).not.toBe(oldId);
    expect(cpu.calls[0]!.signal?.aborted).toBe(true);
    await act(async () => cpu.calls[0]!.resolve(null));
    expect(hook.current!.cpuFailure).toBeNull();
    await act(async () => cpu.calls[1]!.resolve(null));
    expect(hook.current!.cpuFailure).toBe("retry");
    act(() => hook.current!.retryCpu());
    await act(async () => cpu.calls[2]!.reject(new Error("CPUの着手に失敗")));
    expect(hook.current!.cpuFailure).toBe("retry");
    expect(hook.current!.match.state.moveNumber).toBe(0);
    act(() => hook.current!.retryCpu());
    await cpu.answer(3);
    clock.advance(1000);
    expect(hook.current!.cpuFailure).toBeNull();
    expect(hook.current!.match.state.moveNumber).toBe(1);
    hook.unmount();
    expect(cpu.calls[4]!.signal?.aborted).toBe(true);
  } finally {
    random.mockRestore();
  }
});

test("CPUチャンクが取得できないときは局を保ったまま再読み込みを選ぶ", async () => {
  const random = spyOn(Math, "random").mockReturnValue(0);
  const cpu = fakeCpu();
  try {
    const hook = renderHook(() => useFourShogiPractice({ resume: false }, cpu.create), undefined);
    const original = hook.current!.match;
    await act(async () => cpu.calls[0]!.reject(new CpuChunkLoadError("Missing CPU chunk")));
    expect(hook.current!.cpuFailure).toBe("reload");
    expect(hook.current!.match).toBe(original);
    expect((await readPracticeMatch()).match).toEqual(original);
  } finally {
    random.mockRestore();
  }
});

test("保存に失敗しても進行し、次の保存が成功したら案内を解除する", async () => {
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  const storage = denyStorage();
  try {
    const cpu = fakeCpu();
    const hook = renderHook(() => useFourShogiPractice({ resume: false }, cpu.create), undefined);
    await flush();
    expect(hook.current!.storageFailed).toBe(true);
    expect(hook.current!.canPlay).toBe(true);
    storage.mockRestore();
    act(() => hook.current!.handleAction(getLegalActions(hook.current!.match.state)[0]!));
    await flush();
    expect(hook.current!.storageFailed).toBe(false);
    expect((await readPracticeMatch()).match?.state.moveNumber).toBe(1);
  } finally {
    storage.mockRestore();
    random.mockRestore();
  }
});

test("再読み込みで局とレベルを復元し、CPU の待ち時間を数え直す", async () => {
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  const cpu = fakeCpu();
  try {
    const old = renderHook(() => useFourShogiPractice({ resume: false }, cpu.create), undefined);
    act(() => old.current!.start(2, "singles", "restart"));
    act(() => old.current!.handleAction(getLegalActions(old.current!.match.state)[0]!));
    const saved = old.current!.match;
    await cpu.answer(0);
    clock.advance(800);
    old.unmount();
    const resumed = renderHook(() => useFourShogiPractice({ resume: true }, cpu.create), undefined);
    await flush();
    expect(resumed.current!.match).toEqual(saved);
    expect(beacon).toHaveBeenCalledTimes(3);
    expect(cpu.calls[1]!.request.level).toBe(2);
    await cpu.answer(1);
    clock.advance(999);
    expect(resumed.current!.match.state.moveNumber).toBe(1);
    clock.advance(1);
    expect(resumed.current!.match.state.moveNumber).toBe(2);
  } finally {
    random.mockRestore();
  }
});

test("トップからの初回はLv1で、終局の計測は再読み込みしても重複しない", async () => {
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  const cpu = fakeCpu();
  try {
    const first = renderHook(
      () => useFourShogiPractice({ resume: false, entry: "top_button" }, cpu.create),
      undefined,
    );
    const localMatchId = first.current!.match.id;
    clock.advance(1234);
    act(() => first.current!.handleResignClick());
    expect((await readPracticeMatch()).match?.endReported).toBe(true);
    first.unmount();
    const resumed = renderHook(() => useFourShogiPractice({ resume: true }, cpu.create), undefined);
    await flush();
    expect(resumed.current!.match.id).toBe(localMatchId);
    act(() => resumed.current!.leave());
    expect(await sent()).toEqual([
      {
        name: "local_cpu_match_started",
        game: "four-shogi",
        localMatchId,
        cpuLevel: 1,
        entry: "top_button",
        mode: "singles",
        cpus: 3,
      },
      {
        name: "local_cpu_match_ended",
        game: "four-shogi",
        localMatchId,
        cpuLevel: 1,
        result: "completed",
        reason: "resigned",
        rank: 4,
        moveCount: 0,
        durationMs: 1234,
      },
    ]);
  } finally {
    random.mockRestore();
  }
});

test("トップの練習対局リンクから開始すると入口を記録してクエリを置き換える", async () => {
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  try {
    const router = createMemoryRouter([
      {
        element: (
          <ActiveTournamentProvider>
            <AccountLayout />
          </ActiveTournamentProvider>
        ),
        children: [
          { path: "/", element: <LocalCpuMatchLink /> },
          { path: practiceRoutePath, Component: PracticePage },
        ],
      },
    ]);
    const view = render(<RouterProvider router={router} />);
    const link = view.querySelector("a")!;
    expect(link.getAttribute("href")).toBe(`${fourShogiPracticePath}?from=top`);
    await act(async () => {
      link.click();
      await import("../src/shared/BoardAppearanceProvider");
    });
    expect(router.state.location.pathname).toBe(fourShogiPracticePath);
    expect(router.state.location.search).toBe("");
    expect(String(router.state.historyAction)).toBe("REPLACE");
    expect(await sent()).toEqual([
      expect.objectContaining({
        name: "local_cpu_match_started",
        cpuLevel: 1,
        entry: "top_button",
      }),
    ]);
  } finally {
    random.mockRestore();
  }
});

test("長時間開いたローカル対局の経過時間は24時間まで記録する", async () => {
  const cpu = fakeCpu();
  const hook = renderHook(() => useFourShogiPractice({ resume: false }, cpu.create), undefined);
  await flush();
  const now = spyOn(Date, "now").mockReturnValue(
    hook.current!.match.startedAtMs + localCpuMaxDurationMs + 1,
  );
  try {
    await act(async () => hook.current!.leave());
    expect((await sent()).at(-1)).toMatchObject({
      name: "local_cpu_match_ended",
      durationMs: localCpuMaxDurationMs,
      result: "abandoned",
    });
  } finally {
    now.mockRestore();
  }
});

test.each([
  null,
  { ...profile, isGuest: true },
  { ...profile, avatarUrl: "/profile-example.webp" },
])("本人確認を待たずに開始し、登録者の名前とアバターだけを表示する", async (user) => {
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  const restoreSocket = installSocket();
  const complete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "complete")!;
  const width = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "naturalWidth")!;
  Object.defineProperty(HTMLImageElement.prototype, "complete", { ...complete, get: () => true });
  Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { ...width, get: () => 32 });
  try {
    const { view, router } = renderPractice();
    const playerCard = () =>
      view.querySelector('[data-testid="player-card"][aria-label*="あなた"]')!;
    const start = sessionStorage.getItem(storageKey);
    expect(start).not.toBeNull();
    expect(playerCard().getAttribute("aria-label")).toContain("プレイヤー");
    expect(playerCard().querySelector("img")).toBeNull();
    expect(view.textContent).toContain("あなたの番です。");
    expect(view.textContent).not.toMatch(/引分提案|秒読み|準備完了/);
    expect(view.querySelector('[aria-label="対局時計"]')).toBeNull();
    requests.find(({ url }) => url === "/api/account/session")!.respond({ user });
    await flush();
    const registered = Boolean(user && !("isGuest" in user));
    expect(playerCard().getAttribute("aria-label")).toContain(
      registered ? profile.name : "プレイヤー",
    );
    expect(playerCard().querySelector("img")?.getAttribute("src") ?? null).toBe(
      registered ? "/profile-example.webp" : null,
    );
    expect(playerCard().querySelector("button")).toBeNull();
    expect(sessionStorage.getItem(storageKey)).toBe(start);
    press(view, "投了");
    press(dialog(), "キャンセル");
    expect(view.textContent).toContain("あなたの番です。");
    press(view, "投了");
    press(dialog(), "投了する");
    await flush();
    expect(dialog().textContent).toContain("4位");
    expect(dialog().querySelectorAll('a[href="/login"]')).toHaveLength(registered ? 0 : 1);
    clock.advance(5500);
    expect(Socket.instances).toHaveLength(0);
    expect(requests.map(({ url, init }) => [url, init.method ?? "GET"])).toEqual([
      ["/api/account/session", "GET"],
    ]);
    router.dispose();
  } finally {
    random.mockRestore();
    restoreSocket();
    Object.defineProperty(HTMLImageElement.prototype, "complete", complete);
    Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", width);
  }
});

test.each([
  { key: storageKey, raw: "{" },
  { key: "tetraboard:four-shogi-practice", raw: '{"version":1}' },
])("続けられない保存（$key）の案内、再戦、やり直しと退室", async ({ key, raw }) => {
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  const otherKey = practiceStorageKey("shogi");
  sessionStorage.setItem(otherKey, "別のゲームの保存");
  sessionStorage.setItem(key, raw);
  const { router, view } = renderPractice(true);
  try {
    await flush();
    expect(view.textContent).toContain("前の対局を続けられなかったため、新しい対局を始めました。");
    const original = (await readPracticeMatch()).match!;
    press(view, "投了");
    press(dialog(), "投了する");
    random.mockReturnValue(0);
    press(dialog(), "Lv2");
    press(dialog(), "もう一局");
    expect(view.textContent).not.toContain("前の対局を続けられなかった");
    const next = (await readPracticeMatch()).match!;
    expect(next.level).toBe(2);
    expect(next.humanSide).not.toBe(original.humanSide);
    expect(next.id).not.toBe(original.id);
    const resign = [...view.querySelectorAll("button")].find(
      (button) => button.textContent === "投了",
    );
    expect(resign?.disabled).toBe(true);
    random.mockReturnValue(0.99);
    press(view, "やり直す");
    press(dialog(), "Lv1");
    press(dialog(), "やり直す");
    const restarted = (await readPracticeMatch()).match!;
    expect(restarted.id).not.toBe(next.id);
    expect(restarted.level).toBe(1);
    await act(async () => router.navigate(-1));
    expect(dialog().textContent).toContain("退室しますか？");
    press(dialog(), "キャンセル");
    expect(router.state.location.pathname).toBe(fourShogiPracticePath);
    press(view, "退室");
    press(dialog(), "退室する");
    await flush();
    expect(router.state.location.pathname).toBe(lobbyPath);
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(sessionStorage.getItem(otherKey)).toBe("別のゲームの保存");
    const events = (await sent()).map(({ localMatchId, entry, reason, result, cpuLevel }) => ({
      localMatchId,
      entry,
      reason,
      result,
      cpuLevel,
    }));
    expect(events).toEqual([
      {
        localMatchId: original.id,
        entry: "direct",
        reason: undefined,
        result: undefined,
        cpuLevel: 1,
      },
      {
        localMatchId: original.id,
        entry: undefined,
        reason: "resigned",
        result: "completed",
        cpuLevel: 1,
      },
      {
        localMatchId: next.id,
        entry: "rematch",
        reason: undefined,
        result: undefined,
        cpuLevel: 2,
      },
      {
        localMatchId: next.id,
        entry: undefined,
        reason: "restart",
        result: "abandoned",
        cpuLevel: 2,
      },
      {
        localMatchId: restarted.id,
        entry: "restart",
        reason: undefined,
        result: undefined,
        cpuLevel: 1,
      },
      {
        localMatchId: restarted.id,
        entry: undefined,
        reason: "left",
        result: "abandoned",
        cpuLevel: 1,
      },
    ]);
  } finally {
    random.mockRestore();
    router.dispose();
  }
});

test("終局後の退室では確認なしでゲームのロビーに戻る", async () => {
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  const { router, view } = renderPractice();
  try {
    press(view, "投了");
    press(dialog(), "投了する");
    act(() =>
      dialog().querySelector<HTMLButtonElement>('[data-slot="modal-close-trigger"]')!.click(),
    );
    press(view, "退室");
    await flush();
    expect(router.state.location.pathname).toBe(lobbyPath);
  } finally {
    random.mockRestore();
    router.dispose();
  }
});

test.each([
  { label: "ロビーへ", path: lobbyPath, create: false },
  { label: "友達とルームを作る", path: lobbyPath, create: true },
  { label: "ログイン", path: "/login", create: false },
])("結果から $label へ移る", async ({ label, path, create }) => {
  const random = spyOn(Math, "random").mockReturnValue(0.99);
  const { router, view } = renderPractice();
  try {
    press(view, "投了");
    press(dialog(), "投了する");
    const link = [...dialog().querySelectorAll("a")].find((node) => node.textContent === label)!;
    await act(async () => link.click());
    expect(router.state.location.pathname).toBe(path);
    expect(router.state.location.state?.roomEntryIntent === "create").toBe(create);
  } finally {
    random.mockRestore();
    router.dispose();
  }
});
