import { beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import { createMemoryRouter, RouterProvider } from "react-router";
import { createInitialState } from "@tetraboard/reversi";
import {
  publicReversiMatchDetailSchema,
  reversiRoomSchema,
  roomTimeControl,
  type AccountProfile,
  type Room,
} from "@tetraboard/protocol";
import gomokuArchive from "../../../test-fixtures/matches/gomoku-on-five.json";
import reversiArchive from "../../../test-fixtures/matches/reversi-standard-draw.json";
import { AccountContext } from "../src/features/account/useAccount";
import { AccountLayout } from "../src/features/account/AccountSession";
import { accountRequestGeneration } from "../src/features/account/accountRequestScope";
import { MatchReplayPage } from "../src/features/room/MatchReplayPage";
import "../src/features/room/FourReversiRoomDetail";
import "../src/features/room/ReversiRoomDetail";
import "../src/features/room/GomokuMatchReplayView";
import "../src/features/room/FourReversiMatchReplayView";
import "../src/features/room/ReversiMatchReplayView";
import { matchReplayLoader, publicMatchReplayLoader } from "../src/features/room/matchReplayLoader";
import { RoomPage } from "../src/features/room/RoomPage";
import { roomLoader } from "../src/features/room/roomLoader";
import { appearanceSettingsKey } from "../src/shared/boardAppearanceSettings";
import "../src/shared/BoardAppearanceProvider";
import "../src/shared/BoardAppearanceVerification";
import * as appearanceVerification from "../src/shared/useBoardAppearanceSettings";
import * as reversiAppearance from "../src/shared/reversiAppearance";
import { browserSettingsKey } from "../src/shared/browserSettings";
import { importBrowserSettingsDialogContent } from "../src/shared/ui/importBrowserSettingsDialogContent";
import { saveRoomMembershipToken } from "../src/shared/roomMembership";
import { profile } from "../test/fixtures/account";
import { replayMatch } from "../test/fixtures/matchReplayFixtures";
import {
  membership,
  now,
  playerIds,
  playingRoom,
  token,
  waitingRoom,
} from "../test/fixtures/rooms";
import { focusAfterSessionInterval, act, clock, flush, render, requests } from "./harness";
import { installSocket, Socket } from "./socket";

let user: AccountProfile;
let key: string;
// 設定ダイアログの中身を読み終えておき、ほかのテストファイルの実行順に依存させません。
beforeAll(() => importBrowserSettingsDialogContent());
beforeEach(() => {
  user = { ...profile, profileId: crypto.randomUUID() };
  key = appearanceSettingsKey(user.profileId!);
  localStorage.setItem(key, '{"shogi":"dark","reversi":"walnut"}');
});

function route(pathname: string, verifyAccount = false) {
  const routes = [
    { path: "/rooms/:id", loader: roomLoader, Component: RoomPage, HydrateFallback: () => null },
    {
      path: "/matches/:matchId",
      loader: publicMatchReplayLoader,
      Component: MatchReplayPage,
      HydrateFallback: () => null,
    },
    {
      path: "/account/matches/:matchId",
      loader: matchReplayLoader,
      Component: MatchReplayPage,
      HydrateFallback: () => null,
    },
  ];
  const router = createMemoryRouter(
    verifyAccount ? [{ Component: AccountLayout, children: routes }] : routes,
    {
      initialEntries: [pathname],
    },
  );
  const ready = new Promise<void>((resolve) => {
    if (router.state.initialized) resolve();
    else {
      const unsubscribe = router.subscribe((state) => {
        if (!state.initialized) return;
        unsubscribe();
        resolve();
      });
    }
  });
  return async () => {
    await ready;
    if (verifyAccount) {
      const view = render(<RouterProvider router={router} />);
      await flush();
      return view;
    }
    const view = render(
      <AccountContext.Provider
        value={{
          user,
          generation: accountRequestGeneration(),
          sessionViewerRef: "appearance-session",
          loading: false,
          error: null,
          refresh: async () => {},
          update: () => {},
          isConfirmedSession: (candidate) => candidate === user,
        }}
      >
        <RouterProvider router={router} />
      </AccountContext.Provider>,
    );
    await flush();
    return view;
  };
}

function reads() {
  return requests.filter(({ url }) => url === "/api/account/supporter");
}

function qualify(viewerRef = "appearance-session") {
  reads()
    .at(-1)!
    .respond({
      active: true,
      until: new Date(Date.now() + 600_000).toISOString(),
      cancelAtPeriodEnd: false,
      firstPaidAt: null,
      viewerRef,
    });
}

function board(view: HTMLElement) {
  return view.querySelector<HTMLElement>('[role="group"][aria-label$="リバーシの盤面"]')!;
}

function expectAppearance(view: HTMLElement, id: string, cards: number) {
  expect(board(view).dataset.reversiAppearance).toBe(id);
  const scores = [...view.querySelectorAll<HTMLElement>('[data-testid="player-stone-count"]')];
  expect(scores).toHaveLength(cards);
  expect(scores.map((score) => score.dataset.reversiAppearance)).toEqual(
    Array.from({ length: cards }, () => id),
  );
}

function expectBoardLoading(view: HTMLElement) {
  expect(board(view)).toBeNull();
  expect(view.textContent).toContain("盤面を読み込んでいます…");
}

function button(root: ParentNode, label: string) {
  return root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
}

async function connect(room: Room, host: boolean) {
  if (host) saveRoomMembershipToken(room.id, token);
  const mount = route(`/rooms/${room.id}${host ? "" : "?watch=1"}`);
  requests
    .find(({ url }) => url.startsWith(`/api/rooms/${room.id}?`))!
    .respond({
      room,
      presence: { hostPlayerId: playerIds[0], connectedPlayerIds: room.players.map((p) => p.id) },
      serverNowMs: now,
    });
  await flush();
  if (host) {
    requests.find(({ url }) => url === `/api/rooms/${room.id}/me`)!.respond(membership);
    await flush();
  }
  const view = await mount();
  const socket = Socket.instances.at(-1)!;
  socket.open();
  socket.snapshot(room);
  if (host) socket.receive({ type: "room.authenticated", membership });
  return { view, socket };
}

test("四人リバーシの対局中は設定を共有し、切替後も合法手だけを一度送信する", async () => {
  const restore = installSocket();
  try {
    const room = playingRoom();
    const { view, socket } = await connect(room, true);
    expectBoardLoading(view);
    act(() => view.querySelector<HTMLElement>('[role="tab"][data-key="room"]')!.click());
    const settings = button(view, "表示・サウンド設定");
    act(() => settings.click());
    await flush();
    expect(document.querySelectorAll('[role="dialog"] [role="switch"]')).toHaveLength(3);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "このブラウザで共通の設定です。",
    );
    await flush();
    expect(document.querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect(reads()).toHaveLength(1);

    await act(async () => {
      qualify();
      await import("../src/shared/ui/BoardAppearanceChoiceGroups");
    });
    await flush();
    expectAppearance(view, "walnut", 4);
    expect(
      [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((radio) =>
        radio.getAttribute("aria-label"),
      ),
    ).toEqual(["標準", "ウォールナット", "スレート"]);
    expect(
      document.querySelector<HTMLInputElement>('input[aria-label="ウォールナット"]')?.checked,
    ).toBe(true);
    act(() => document.querySelector<HTMLInputElement>('input[aria-label="スレート"]')!.click());
    expectAppearance(view, "slate", 4);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ shogi: "dark", reversi: "slate" });
    act(() => button(document, "閉じる").click());
    await flush();
    clock.advance(16);
    expect(document.activeElement === settings).toBe(true);
    act(() => view.querySelector<HTMLElement>('[role="tab"][data-key="board"]')!.click());

    const occupied = board(view).querySelector<HTMLButtonElement>("button[data-disabled]")!;
    const legal = board(view).querySelector<HTMLButtonElement>('button[aria-label$="置けます"]')!;
    expect(occupied.disabled).toBe(true);
    expect(legal.disabled).toBe(false);
    expect(legal.querySelector(".reversi-legal-move")).not.toBeNull();
    const coordinate = legal.getAttribute("aria-label")!;
    act(() => {
      occupied.click();
      legal.click();
    });
    expect(socket.sent.filter((message) => message.type === "room.game.action")).toEqual([
      {
        type: "room.game.action",
        action: {
          type: "placeStone",
          position: { x: coordinate.charCodeAt(0) - 65, y: Number(coordinate[1]) - 1 },
        },
        roundId: room.roundId,
        positionRevision: room.positionRevision,
      },
    ]);

    clock.advance(60_000);
    expect(reads()).toHaveLength(2);
    expectAppearance(view, "slate", 4);
    clock.advance(10_000);
    expect(reads()[1]!.init.signal?.aborted).toBe(true);
    expectAppearance(view, "classic", 4);
    expect(JSON.parse(localStorage.getItem(key)!).reversi).toBe("slate");
  } finally {
    restore();
  }
});

test.each(["正常", "404", "10秒後に成功"])(
  "資格照合のJSが保留でも接続を進め、取得結果（%s）で着手できる",
  async (outcome) => {
    const verification =
      Promise.withResolvers<
        Awaited<ReturnType<typeof appearanceVerification.loadBoardAppearanceVerification>>
      >();
    const load = spyOn(
      appearanceVerification,
      "loadBoardAppearanceVerification",
    ).mockReturnValueOnce(verification.promise);
    const restore = installSocket();
    try {
      const { view, socket } = await connect(playingRoom(), true);
      expectBoardLoading(view);
      expect(load).toHaveBeenCalledTimes(1);
      expect(reads()).toHaveLength(0);
      expect(Socket.instances).toHaveLength(1);
      if (outcome === "10秒後に成功") {
        clock.advance(9_999);
        expectBoardLoading(view);
        clock.advance(1);
        expectAppearance(view, "classic", 4);
      }
      const fallbackBoard = board(view);

      if (outcome === "404") {
        verification.reject(new Error("verification 404"));
      } else {
        await act(async () => {
          verification.resolve(await import("../src/shared/BoardAppearanceVerification"));
        });
        qualify();
      }
      await flush();
      expectAppearance(view, outcome === "404" ? "classic" : "walnut", 4);
      if (fallbackBoard) expect(board(view)).toBe(fallbackBoard);
      act(() =>
        board(view).querySelector<HTMLButtonElement>('button[aria-label$="置けます"]')!.click(),
      );
      expect(Socket.instances).toHaveLength(1);
      expect(socket.sent.filter((message) => message.type === "room.game.action")).toHaveLength(1);
    } finally {
      load.mockRestore();
      restore();
    }
  },
);

test.each(["別セッション", "本人照会の打ち切り", "資格照会の打ち切り"])(
  "履歴復元後に%sでも棋譜送りと盤の向きを保って標準を使える",
  async (outcome) => {
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const match = reversiArchive.detail;
    const path = `/matches/${match.id}`;
    const mount = route(`${path}?position=0`, true);
    requests.find(({ url }) => url === `/api${path}?includeMatchKind=1`)!.respond({ match });
    const view = await mount();
    expectBoardLoading(view);
    sessions()[0]!.respond({ user }, 200, { "X-Supporter-Viewer-Ref": "appearance-session" });
    await flush();
    qualify();
    await flush();
    expectAppearance(view, "walnut", 2);
    act(() => button(view, "棋譜を1つ進む").click());
    act(() => button(view, "盤面を時計回りに180度回転").click());
    const firstSquare = () => board(view).querySelector("button")?.getAttribute("aria-label");
    const lastMove = () =>
      board(view).querySelector('button[aria-label$="直前の手"]')?.getAttribute("aria-label");
    const originalMove = lastMove();
    const originalSquare = firstSquare();
    expect(originalMove).toBeTruthy();
    expect(originalSquare).toMatch(/^H8：/);

    act(() => {
      window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
      expectBoardLoading(view);
    });
    act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    expectBoardLoading(view);
    const restored = sessions()[1]!;
    if (outcome !== "本人照会の打ち切り") {
      restored.respond({ user }, 200, { "X-Supporter-Viewer-Ref": "other-session" });
      await flush();
      expectBoardLoading(view);
    }
    const qualification = reads()[1];
    if (outcome === "別セッション") {
      qualification!.respond({
        active: false,
        until: null,
        cancelAtPeriodEnd: false,
        firstPaidAt: null,
        viewerRef: "other-session",
      });
    } else {
      clock.advance(9_999);
      expectBoardLoading(view);
      clock.advance(1);
      expect((qualification ?? restored).init.signal?.aborted).toBe(true);
      restored.respond({ user }, 200, { "X-Supporter-Viewer-Ref": "appearance-session" });
      qualification?.respond({
        active: true,
        until: null,
        cancelAtPeriodEnd: false,
        firstPaidAt: null,
        viewerRef: "other-session",
      });
    }
    await flush();
    expectAppearance(view, "classic", 2);
    expect(firstSquare()).toBe(originalSquare);
    expect(lastMove()).toBe(originalMove);
    act(() => button(view, "棋譜を1つ進む").click());
    expect(lastMove()).not.toBe(originalMove);
    expect(requests.filter(({ url }) => url.startsWith(`/api${path}?`))).toHaveLength(1);
    expect(localStorage.getItem(key)).toBe('{"shogi":"dark","reversi":"walnut"}');
  },
);

test.each([
  ["初回表示", "appearance-session"],
  ["初回表示", "new-session"],
  ["履歴復元", "appearance-session"],
  ["履歴復元", "new-session"],
])(
  "%sの盤の待機終了後に本人が確定したら別セッションの資格だけを新たに確認する（%s）",
  async (start, viewerRef) => {
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const match = reversiArchive.detail;
    const path = `/matches/${match.id}`;
    const mount = route(`${path}?position=0`, true);
    requests.find(({ url }) => url === `/api${path}?includeMatchKind=1`)!.respond({ match });
    const view = await mount();
    if (start === "履歴復元") {
      sessions()[0]!.respond({ user: null });
      await flush();
      expectAppearance(view, "classic", 2);
      act(() => window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true })));
      act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    }
    sessions().at(-1)!.respond({ user }, 200, { "X-Supporter-Viewer-Ref": "appearance-session" });
    await flush();
    expectBoardLoading(view);
    expect(reads()).toHaveLength(1);
    const original = reads()[0]!;

    clock.advance(9_000);
    focusAfterSessionInterval();
    expect(original.init.signal?.aborted).toBe(true);
    clock.advance(999);
    expectBoardLoading(view);
    clock.advance(1);
    expectAppearance(view, "classic", 2);
    const lastMove = () => board(view).querySelector('button[aria-label$="直前の手"]');
    const before = lastMove();
    act(() => button(view, "棋譜を1つ進む").click());
    expect(lastMove()).not.toBe(before);

    clock.advance(1_000);
    sessions().at(-1)!.respond({ user }, 200, { "X-Supporter-Viewer-Ref": viewerRef });
    original.respond({ active: true, until: null, viewerRef: "appearance-session" });
    await flush();
    expectAppearance(view, "classic", 2);
    if (viewerRef === "appearance-session") {
      expect(reads()).toHaveLength(1);
    } else {
      expect(reads()).toHaveLength(2);
      clock.advance(9_999);
      expectAppearance(view, "classic", 2);
      qualify(viewerRef);
      await flush();
      expectAppearance(view, "walnut", 2);
    }
  },
);

test.each(["資格", "照合JS", "外観CSS"])(
  "履歴復元で%sを待つ間にフォーカスが重なっても最初の待機から10秒で操作できる",
  async (phase) => {
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const headers = { "X-Supporter-Viewer-Ref": "appearance-session" };
    const verification =
      Promise.withResolvers<typeof import("../src/shared/BoardAppearanceVerification")>();
    const css = Promise.withResolvers<boolean>();
    const loadVerification = spyOn(appearanceVerification, "loadBoardAppearanceVerification");
    const loadCss = spyOn(reversiAppearance, "loadReversiAppearanceStyles");
    try {
      const match = reversiArchive.detail;
      const path = `/matches/${match.id}`;
      const mount = route(`${path}?position=0`, true);
      requests.find(({ url }) => url === `/api${path}?includeMatchKind=1`)!.respond({ match });
      const view = await mount();
      sessions()[0]!.respond({ user: null });
      await flush();
      expectAppearance(view, "classic", 2);

      if (phase === "照合JS") loadVerification.mockReturnValue(verification.promise);
      if (phase === "外観CSS") loadCss.mockReturnValue(css.promise);
      act(() => window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true })));
      act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
      sessions()[1]!.respond({ user }, 200, headers);
      await flush();
      if (phase === "外観CSS") {
        qualify();
        await flush();
        expect(loadCss).toHaveBeenCalled();
      }
      expectBoardLoading(view);

      for (const index of [2, 3]) {
        clock.advance(4_100);
        const previousMembership = reads().at(-1);
        focusAfterSessionInterval();
        sessions()[index]!.respond({ user }, 200, headers);
        await flush();
        if (phase === "外観CSS") {
          qualify();
          await flush();
        }
        if (phase === "資格") {
          expect(previousMembership!.init.signal?.aborted).toBe(true);
          expect(reads()).toHaveLength(index);
        }
        expectBoardLoading(view);
      }

      clock.advance(1_799);
      expectBoardLoading(view);
      clock.advance(1);
      await flush();
      expectAppearance(view, "classic", 2);
      const lastMove = () => board(view).querySelector('button[aria-label$="直前の手"]');
      const before = lastMove();
      act(() => button(view, "棋譜を1つ進む").click());
      expect(lastMove()).not.toBe(before);

      if (phase === "資格") {
        expect(reads().every(({ init }) => init.signal?.aborted)).toBe(true);
        for (const request of reads()) {
          request.respond({ active: true, until: null, viewerRef: "appearance-session" });
        }
      } else if (phase === "照合JS") {
        await act(async () => {
          verification.resolve(await import("../src/shared/BoardAppearanceVerification"));
        });
        qualify();
      } else {
        await act(async () => css.resolve(true));
      }
      await flush();
      expectAppearance(view, phase === "資格" ? "classic" : "walnut", 2);
    } finally {
      loadVerification.mockRestore();
      loadCss.mockRestore();
    }
  },
);

test.each(["標準", "未設定"])("外観が%sなら資格照合JSを待たず着手できる", async (kind) => {
  if (kind === "標準") localStorage.setItem(key, '{"reversi":"classic"}');
  else localStorage.removeItem(key);
  const verification =
    Promise.withResolvers<
      Awaited<ReturnType<typeof appearanceVerification.loadBoardAppearanceVerification>>
    >();
  const load = spyOn(appearanceVerification, "loadBoardAppearanceVerification").mockReturnValueOnce(
    verification.promise,
  );
  const restore = installSocket();
  try {
    const { view, socket } = await connect(playingRoom(), true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(reads()).toHaveLength(0);
    expectAppearance(view, "classic", 4);
    act(() =>
      board(view).querySelector<HTMLButtonElement>('button[aria-label$="置けます"]')!.click(),
    );
    expect(socket.sent.filter((message) => message.type === "room.game.action")).toHaveLength(1);
  } finally {
    load.mockRestore();
    restore();
  }
});

test.each(["正常", "404", "10秒後に成功"])(
  "追加CSSが保留でも棋譜送りと共通設定を使え、取得結果（%s）で局面を失わない",
  async (outcome) => {
    const css = Promise.withResolvers<boolean>();
    const load = spyOn(reversiAppearance, "loadReversiAppearanceStyles").mockReturnValue(
      css.promise,
    );
    try {
      const match = reversiArchive.detail;
      const path = `/matches/${match.id}`;
      const mount = route(`${path}?position=0`);
      requests.find(({ url }) => url === `/api${path}?includeMatchKind=1`)!.respond({ match });
      const view = await mount();
      qualify();
      await flush();
      expect(load).toHaveBeenCalled();
      expectBoardLoading(view);
      const lastMove = () =>
        board(view)?.querySelector('button[aria-label$="直前の手"]')?.getAttribute("aria-label");
      act(() => button(view, "棋譜を1つ進む").click());
      expectBoardLoading(view);

      await act(async () => button(view, "表示・サウンド設定").click());
      const dialog = document.querySelector('[role="dialog"]')!;
      expect(dialog.querySelectorAll('[role="switch"]')).toHaveLength(3);
      expect(dialog.textContent).toContain("このブラウザで共通の設定です。");
      act(() =>
        dialog.querySelector<HTMLInputElement>('input[aria-label="着手アニメーション"]')!.click(),
      );
      expect(JSON.parse(localStorage.getItem(browserSettingsKey)!).boardAnimationsEnabled).toBe(
        false,
      );
      if (outcome === "10秒後に成功") {
        clock.advance(9_999);
        expectBoardLoading(view);
        clock.advance(1);
        await flush();
        expectAppearance(view, "classic", 2);
        expect(lastMove()).toBeTruthy();
      }
      const fallbackBoard = board(view);
      const fallbackMove = lastMove();
      await act(async () => css.resolve(outcome !== "404"));
      expectAppearance(view, outcome === "404" ? "classic" : "walnut", 2);
      const firstMove = lastMove();
      expect(firstMove).toBeTruthy();
      if (fallbackBoard) {
        expect(board(view)).toBe(fallbackBoard);
        expect(firstMove).toBe(fallbackMove);
      }
      act(() => button(document, "閉じる").click());
      act(() => button(view, "棋譜を1つ進む").click());
      expect(lastMove()).not.toBe(firstMove);
    } finally {
      load.mockRestore();
    }
  },
);

test("二人リバーシの観戦から直前局へ移ってもテーマと座標を保ち、別タブの変更を反映する", async () => {
  const restore = installSocket();
  try {
    const match = publicReversiMatchDetailSchema.parse(reversiArchive.detail);
    const room = reversiRoomSchema.parse({
      ...waitingRoom(),
      settings: match.settings,
      status: "playing",
      roundId: match.id,
      players: waitingRoom()
        .players.slice(0, 2)
        .map((player, seat) => ({
          ...player,
          color: seat === 0 ? "black" : "white",
        })),
      game: createInitialState(),
      clock: {
        remainingMainMs: { black: 300000, white: 300000 },
        turnStartedAt: now,
        turnExpiresAt: now + 330000,
      },
    });
    const { view, socket } = await connect(room, false);
    qualify();
    await flush();
    expectAppearance(view, "walnut", 2);
    expect(board(view).querySelectorAll("button:enabled")).toHaveLength(0);
    const firstSquare = () => board(view).querySelector("button")!.getAttribute("aria-label");
    expect(firstSquare()).toMatch(/^A1：/);
    act(() => button(view, "盤面を時計回りに180度回転").click());
    expect(firstSquare()).toMatch(/^H8：/);

    socket.snapshot(
      reversiRoomSchema.parse({
        ...room,
        status: "waiting",
        roundId: null,
        clock: null,
        game: null,
        settings: { game: "reversi", timeControl: roomTimeControl },
        players: room.players.map((player) => ({ ...player, color: null })),
        lastRound: {
          game: match.game,
          replay: match.replay,
          players: match.participants.map(({ id, name, color }) => ({ id, name, color })),
        },
      }),
    );
    expect(board(view).querySelector('button[aria-label$="直前の手"]')).not.toBeNull();
    expectAppearance(view, "walnut", 0);
    act(() =>
      window.dispatchEvent(
        new window.StorageEvent("storage", {
          key,
          newValue: '{"shogi":"dark","reversi":"slate"}',
          storageArea: localStorage,
        }),
      ),
    );
    expectAppearance(view, "slate", 0);
    expect(firstSquare()).toMatch(/^H8：/);
    expect(reads()).toHaveLength(1);
  } finally {
    restore();
  }
});

test.each([
  { name: "二人の公開棋譜", match: reversiArchive.detail, publicView: true, cards: 2 },
  { name: "四人の本人用棋譜", match: replayMatch("doubles"), publicView: false, cards: 4 },
])(
  "保存棋譜は閲覧者の選択を使い、設定を一系統に絞る（$name）",
  async ({ match, publicView, cards }) => {
    const path = `${publicView ? "" : "/account"}/matches/${match.id}`;
    const mount = route(path);
    requests.find(({ url }) => url === `/api${path}?includeMatchKind=1`)!.respond({ match });
    const view = await mount();
    expectBoardLoading(view);
    qualify();
    await flush();
    expectAppearance(view, "walnut", cards);

    act(() => button(view, "表示・サウンド設定").click());
    await flush();
    expect(document.querySelectorAll('input[type="radio"]')).toHaveLength(3);
    act(() => document.querySelector<HTMLInputElement>('input[aria-label="スレート"]')!.click());
    expectAppearance(view, "slate", cards);
    expect(reads()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ shogi: "dark", reversi: "slate" });
  },
);

test("五目並べの公開棋譜では会員資格を確認し、五目並べの設定だけを表示する", async () => {
  const match = gomokuArchive.detail;
  const path = `/matches/${match.id}`;
  const mount = route(path);
  requests.find(({ url }) => url === `/api${path}?includeMatchKind=1`)!.respond({ match });
  const view = await mount();
  act(() => button(view, "表示・サウンド設定").click());
  await flush();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("効果音");
  expect(document.querySelectorAll('input[type="radio"]')).toHaveLength(0);
  expect(reads()).toHaveLength(1);

  qualify();
  await act(async () => {
    await import("../src/shared/ui/BoardAppearanceChoiceGroups");
  });
  await flush();
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("五目並べの盤と石");
  expect(dialog.textContent).not.toContain("リバーシの盤と石");
  expect(
    [...dialog.querySelectorAll('input[type="radio"]')].map((radio) =>
      radio.getAttribute("aria-label"),
    ),
  ).toEqual(["標準", "青磁", "夜藍"]);
  expect(view.querySelector("[data-reversi-appearance]")).toBeNull();
  expect(reads()).toHaveLength(1);
});
