import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { type ReactNode } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import {
  publicGomokuMatchDetailSchema,
  isShogiRoom,
  type AccountProfile,
} from "@tetraboard/protocol";
import { FourShogiBoardLayout } from "@tetraboard/shogi-ui/board";
import * as shogiImages from "@tetraboard/shogi-ui/images";
import gomokuArchive from "../../../test-fixtures/matches/gomoku-on-five.json";
import { AccountLayout } from "../src/features/account/AccountSession";
import { AccountContext, useAccount } from "../src/features/account/useAccount";
import {
  accountRequestGeneration,
  advanceAccountRequestGeneration,
} from "../src/features/account/accountRequestScope";
import { ShogiRoomAppearance } from "../src/features/room/ShogiRoomAppearance";
import { RoomInfoCard } from "../src/features/room/RoomInfo";
import GomokuMatchReplayView from "../src/features/room/GomokuMatchReplayView";
import FourShogiRoomDetail from "../src/features/room/FourShogiRoomDetail";
import ShogiMatchReplayView from "../src/features/room/ShogiMatchReplayView";
import ShogiRoomDetail from "../src/features/room/ShogiRoomDetail";
import { createShogiReplayFrame } from "../src/features/room/standardShogiReplayV1";
import { useActiveSupporterMembership } from "../src/features/supporter/useActiveSupporterMembership";
import { AppHeader } from "../src/shared/ui/AppHeader";
import {
  boardAppearanceChoices,
  lazyBoardAppearanceChoices,
} from "../src/shared/ui/boardAppearanceChoices";
import { appearanceSettingsKey } from "../src/shared/boardAppearanceSettings";
import "../src/shared/BoardAppearanceVerification";
import { BoardAppearanceProvider } from "../src/shared/BoardAppearanceProvider";
import { profile } from "../test/fixtures/account";
import {
  initialShogiState,
  playingShogiRoom,
  waitingShogiRoom,
  publicShogiState,
} from "../test/fixtures/fourShogiFixtures";
import {
  standardInitialState,
  standardPlayingRoom,
  standardSavedRound,
  standardWaitingRoom,
} from "../test/fixtures/standardShogiFixtures";
import {
  membership as hostMembership,
  now,
  playerIds,
  token,
  waitingRoom,
} from "../test/fixtures/rooms";
import { saveRoomMembershipToken } from "../src/shared/roomMembership";
import { act, clock, flush, press, render, requests, rerender } from "./harness";
import { installSocket, Socket } from "./socket";

let user: AccountProfile;
let load: ReturnType<typeof spyOn<typeof shogiImages, "loadShogiSprites">>;
let prepare: ReturnType<typeof spyOn<typeof shogiImages.shogiImageStore, "prepare">>;
let status: ReturnType<typeof spyOn<typeof shogiImages.shogiImageStore, "getStatus">>;

beforeEach(() => {
  user = { ...profile, profileId: crypto.randomUUID() };
  localStorage.setItem(appearanceSettingsKey(user.profileId!), '{"shogi":"futamoji"}');
  load = spyOn(shogiImages, "loadShogiSprites");
  prepare = spyOn(shogiImages.shogiImageStore, "prepare").mockResolvedValue();
  status = spyOn(shogiImages.shogiImageStore, "getStatus").mockReturnValue("ready");
});
afterEach(() => {
  load.mockRestore();
  prepare.mockRestore();
  status.mockRestore();
});

function account(
  child: ReactNode,
  viewer = user as AccountProfile | null,
  viewerRef = "initial-session",
  confirmed = true,
  pathname = "/",
) {
  return (
    <MemoryRouter initialEntries={[pathname]}>
      <AccountContext.Provider
        value={{
          user: viewer,
          generation: accountRequestGeneration(),
          sessionViewerRef: viewerRef,
          loading: !confirmed,
          error: null,
          refresh: async () => {},
          update: () => {},
          isConfirmedSession: (candidate) => confirmed && candidate === viewer,
        }}
      >
        {child}
      </AccountContext.Provider>
    </MemoryRouter>
  );
}

function room(page = "shogi-room", standard = false) {
  const settings = standard ? standardWaitingRoom().settings : waitingShogiRoom().settings;
  return (
    <BoardAppearanceProvider game={settings.game} page={page}>
      <ShogiRoomAppearance standard={standard}>
        <RoomInfoCard roomId="12345" settings={settings}>
          {null}
        </RoomInfoCard>
        <FourShogiBoardLayout
          standard={standard}
          game={publicShogiState(initialShogiState())}
          canPlay={false}
          viewerSide="south"
          revision="initial"
          legalActions={[]}
          playerCards={{}}
          onAction={() => {}}
        />
      </ShogiRoomAppearance>
    </BoardAppearanceProvider>
  );
}

function reads() {
  return requests.filter(({ url }) => url === "/api/account/supporter");
}

function membership(viewerRef: string | undefined = "initial-session", active = true, ms = 60_000) {
  return {
    active,
    until: new Date(Date.now() + ms).toISOString(),
    cancelAtPeriodEnd: false,
    firstPaidAt: null,
    viewerRef,
  };
}
const recheckAfter = 60_000;
const requestTimeout = 10_000;

function liveRoom(game: "shogi" | "four-shogi", playing = true) {
  const initialRoom =
    game === "shogi"
      ? playing
        ? standardPlayingRoom()
        : standardWaitingRoom()
      : playing
        ? playingShogiRoom()
        : waitingShogiRoom();
  const spectator = game === "four-shogi";
  if (!spectator) saveRoomMembershipToken(initialRoom.id, token);
  const options = {
    invited: false,
    initialMembership: spectator ? null : hostMembership,
    initialServerNowMs: now,
    initialPresence: {
      hostPlayerId: playerIds[0],
      connectedPlayerIds: initialRoom.players.map(({ id }) => id),
    },
  };
  const view = render(
    account(
      <BoardAppearanceProvider game={initialRoom.settings.game} page={initialRoom.instanceId}>
        {isShogiRoom(initialRoom) ? (
          <ShogiRoomDetail initialRoom={initialRoom} {...options} />
        ) : (
          <FourShogiRoomDetail initialRoom={initialRoom} {...options} />
        )}
      </BoardAppearanceProvider>,
    ),
  );
  const socket = Socket.instances.at(-1)!;
  socket.open();
  socket.snapshot(initialRoom);
  if (!spectator) socket.receive({ type: "room.authenticated", membership: hostMembership });
  return view;
}

async function settle() {
  await flush();
  await act(async () => {
    await Promise.allSettled(load.mock.results.map((result) => result.value));
  });
  await flush();
}
function open(view: HTMLElement) {
  act(() => view.querySelector<HTMLButtonElement>('[aria-label="表示・サウンド設定"]')!.click());
}
function radios() {
  return [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
}
function expectStorageScope(appearanceVisible: boolean) {
  const common = "このブラウザで共通の設定です。";
  const account =
    "効果音・スタンプ表示・着手アニメーションは、このブラウザで共通の設定です。盤の外観は、このブラウザにアカウントごとに保存します。";
  const paragraphs = [...document.querySelectorAll('[role="dialog"] p')].map((p) => p.textContent);
  expect(paragraphs).toContain(appearanceVisible ? account : common);
  expect(paragraphs).not.toContain(appearanceVisible ? common : account);
}
function expectBoard(view: HTMLElement, id: "classic" | "futamoji" | "dark") {
  const board = view.querySelector<HTMLElement>('[data-testid="shogi-board"]')!;
  const images = view.querySelectorAll<HTMLImageElement>('[data-testid="shogi-piece"]');
  expect(images.length).toBeGreaterThan(0);
  const pattern = id === "classic" ? /\/assets\/(up|down)\// : new RegExp(`/assets/sets/${id}/`);
  expect([...images].every((image) => pattern.test(image.src))).toBe(true);
  expect(board.style.backgroundImage !== "").toBe(id === "classic");
}

test.each(["確認中", "401", "503", "通信失敗", "非会員", "旧形式", "本人不一致", "期限切れ"])(
  "%s は標準を表示し、選択欄・追加画像の読み込みを行わない",
  async (scenario) => {
    const view = render(account(room()));
    open(view);
    expectBoard(view, "classic");
    expect(radios()).toHaveLength(0);
    expectStorageScope(false);
    await flush();
    const request = reads()[0]!;
    expect(request.init.cache).toBe("no-store");
    switch (scenario) {
      case "401":
      case "503":
        request.respond({}, Number(scenario));
        break;
      case "通信失敗":
        request.reject(Error("offline"));
        break;
      case "非会員":
        request.respond(membership("initial-session", false));
        break;
      case "旧形式": {
        const { viewerRef: _viewerRef, ...old } = membership();
        request.respond(old);
        break;
      }
      case "本人不一致":
        request.respond(membership("different-session"));
        break;
      case "期限切れ":
        request.respond(membership("initial-session", true, -1));
        break;
    }
    await settle();
    expectBoard(view, "classic");
    expect(radios()).toHaveLength(0);
    expectStorageScope(false);
    expect(load).not.toHaveBeenCalled();
    expect(prepare.mock.calls.every(([src]) => !src.includes("/assets/sets/"))).toBe(true);
    expect(document.querySelector('[role="dialog"] img')).toBeNull();
    clock.advance(recheckAfter * 2);
    expect(reads()).toHaveLength(1);
  },
);

test.each(["ゲスト", "未ログイン", "本人未確認"])(
  "%s では会員 API と設定ストレージを使わない",
  async (kind) => {
    const viewer = kind === "未ログイン" ? null : { ...user, isGuest: kind === "ゲスト" };
    const key = appearanceSettingsKey(user.profileId!);
    const get = spyOn(localStorage, "getItem");
    const set = spyOn(localStorage, "setItem");
    try {
      const view = render(account(room(), viewer, "initial-session", kind !== "本人未確認"));
      open(view);
      await settle();
      expect(reads()).toHaveLength(0);
      expectBoard(view, "classic");
      expect(radios()).toHaveLength(0);
      expectStorageScope(false);
      expect(load).not.toHaveBeenCalled();
      expect(prepare.mock.calls.every(([src]) => !src.includes("/assets/sets/"))).toBe(true);
      expect(get.mock.calls.some(([requested]) => requested === key)).toBe(false);
      expect(set.mock.calls.some(([requested]) => requested === key)).toBe(false);
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  },
);

test.each(["404", "遅着"])(
  "五目の選択欄が保留の共通ヘッダーで将棋・リバーシを保存でき、%s 後も設定とフォーカスを保つ",
  async (outcome) => {
    const pending =
      Promise.withResolvers<typeof import("../src/shared/ui/GomokuAppearanceChoices")>();
    const loadGomoku = mock(() => pending.promise);
    const original = boardAppearanceChoices.gomoku;
    boardAppearanceChoices.gomoku = lazyBoardAppearanceChoices(loadGomoku);
    try {
      const key = appearanceSettingsKey(user.profileId!);
      const view = render(account(<AppHeader homeTo="/" homeLabel="ロビー" />));
      expect(reads()).toHaveLength(0);
      expect(loadGomoku).not.toHaveBeenCalled();
      open(view);
      await act(async () => {
        await import("../src/shared/ui/BoardAppearanceSetting");
      });
      expect(radios()).toHaveLength(0);
      expectStorageScope(false);
      expect(loadGomoku).not.toHaveBeenCalled();
      expect(reads()).toHaveLength(1);

      await act(async () => {
        reads()[0]!.respond(membership());
        await Promise.all([
          import("../src/shared/ui/ShogiAppearanceChoices"),
          import("../src/shared/ui/ReversiAppearanceChoices"),
        ]);
      });
      await settle();
      expect(loadGomoku).toHaveBeenCalledTimes(1);
      const ready = radios();
      expect(ready.map((radio) => radio.getAttribute("aria-label"))).toEqual([
        "標準",
        "二文字",
        "ダーク",
        "標準",
        "ウォールナット",
        "スレート",
      ]);
      expectStorageScope(true);
      expect(ready[1].checked).toBe(true);
      for (const radio of [ready[1], ready[3]]) {
        act(() => {
          radio.focus();
          radio.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        });
      }
      expect(localStorage.getItem(key)).toBe('{"shogi":"dark","reversi":"walnut"}');
      const switches = [
        ...document.querySelectorAll<HTMLInputElement>('[role="dialog"] [role="switch"]'),
      ];
      expect(switches).toHaveLength(3);
      for (const control of switches) {
        expect(control.checked).toBe(true);
        act(() => control.click());
        expect(control.checked).toBe(false);
      }
      act(() => ready[4].focus());

      await act(async () => {
        if (outcome === "404") pending.reject(new Error("404"));
        else pending.resolve(await import("../src/shared/ui/GomokuAppearanceChoices"));
      });
      expect(radios()).toHaveLength(outcome === "404" ? 6 : 9);
      expect(radios()[4]).toBe(ready[4]);
      expect(document.activeElement).toBe(ready[4]);
      expect(ready[2].checked).toBe(true);
      expect(ready[4].checked).toBe(true);
      expectStorageScope(true);
      expect(switches.every((control) => !control.checked)).toBe(true);
      expect(reads()).toHaveLength(1);
      expect(localStorage.getItem(key)).toBe('{"shogi":"dark","reversi":"walnut"}');
      expect(load).not.toHaveBeenCalled();

      act(() => document.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
      clock.advance(500);
      await flush();
      expect(document.activeElement).toBe(view.querySelector('[aria-label="表示・サウンド設定"]'));
    } finally {
      boardAppearanceChoices.gomoku = original;
    }
  },
);

test.each(["ルーム", "保存棋譜"])(
  "%s の選択欄が保留の間は共通の保存案内を表示する",
  async (page) => {
    const pending =
      Promise.withResolvers<typeof import("../src/shared/ui/ShogiAppearanceChoices")>();
    const loadChoices = mock(() => pending.promise);
    const original = boardAppearanceChoices.shogi;
    boardAppearanceChoices.shogi = lazyBoardAppearanceChoices(loadChoices);
    try {
      const match = standardSavedRound().match;
      const replay = page === "保存棋譜";
      const view = render(
        replay
          ? account(
              <BoardAppearanceProvider game="shogi" page={match.id}>
                <ShogiMatchReplayView
                  match={match}
                  frames={[createShogiReplayFrame(standardInitialState())]}
                />
              </BoardAppearanceProvider>,
              user,
              "initial-session",
              true,
              `/account/matches/${match.id}`,
            )
          : account(room()),
      );
      open(view);
      await act(async () => {
        await Promise.all([
          import("../src/shared/BoardAppearanceVerification"),
          import("../src/shared/ui/BoardAppearanceSetting"),
        ]);
      });
      expectStorageScope(false);
      expect(loadChoices).not.toHaveBeenCalled();
      reads()[0]!.respond(membership());
      await settle();
      expectBoard(view, "futamoji");
      expect(loadChoices).toHaveBeenCalledTimes(1);
      expect(radios()).toHaveLength(0);
      expectStorageScope(false);
      expect(document.querySelectorAll('[role="dialog"] [role="switch"]')).toHaveLength(3);
      expect(reads()).toHaveLength(1);
    } finally {
      boardAppearanceChoices.shogi = original;
    }
  },
);

test("他のゲームのルームには選択欄を出さず会員資格も取得しない", async () => {
  const view = render(
    account(
      <RoomInfoCard
        roomId="12345"
        settings={{
          timeControl: waitingRoom().settings.timeControl,
          game: "gomoku",
          forbiddenRules: true,
        }}
      >
        {null}
      </RoomInfoCard>,
    ),
  );
  open(view);
  await settle();
  expect(reads()).toHaveLength(0);
  expect(radios()).toHaveLength(0);
  expectStorageScope(false);
  clock.advance(recheckAfter * 2);
  expect(reads()).toHaveLength(0);
});

function EnterTestRoom() {
  const account = useAccount();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      disabled={!account.user}
      onClick={() => {
        account.update(account.user);
        void navigate("/rooms/12345");
      }}
    >
      ルームに入る
    </button>
  );
}

function AdditionalMembershipConsumer() {
  useActiveSupporterMembership();
  return null;
}

test.each(["本人参照あり", "本人参照なし"])(
  "ルーム参加で本人参照が消えたら一度だけセッションを再確認する（応答は%s）",
  async (result) => {
    const recovered = result === "本人参照あり";
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
    const view = render(
      <MemoryRouter>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route path="/" element={<EnterTestRoom />} />
            <Route
              path="/rooms/12345"
              element={
                <>
                  {room()}
                  {!recovered && <AdditionalMembershipConsumer />}
                </>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    sessions()[0]!.respond({ user }, 200, headers);
    await flush();
    press(view, "ルームに入る");
    await settle();
    expectBoard(view, "classic");
    expect(sessions()).toHaveLength(2);
    expect(reads()).toHaveLength(0);

    sessions()[1]!.respond({ user }, 200, recovered ? headers : {});
    await settle();
    open(view);
    await settle();
    expect(sessions()).toHaveLength(2);
    expect(radios()).toHaveLength(0);
    if (recovered) {
      expect(reads()).toHaveLength(1);
      await flush();
      reads()[0]!.respond(membership());
      await settle();
      expectBoard(view, "futamoji");
      expect(radios()[1]!.checked).toBe(true);
    } else {
      expect(reads()).toHaveLength(0);
      expectBoard(view, "classic");
      expect(load).not.toHaveBeenCalled();
    }
  },
);

test("必要分の準備が済んでから反映し、設定の切替と別タブの選択を同じ盤へ適用する", async () => {
  const pending = Promise.withResolvers<void>();
  prepare.mockImplementation((src) =>
    src.includes("/assets/sets/futamoji/") ? pending.promise : Promise.resolve(),
  );
  const view = render(account(room()));
  await flush();
  reads()[0]!.respond(membership());
  await settle();
  expectBoard(view, "classic");
  expect(prepare.mock.calls.filter(([src]) => src.includes("/assets/sets/futamoji/"))).toHaveLength(
    18,
  );
  await act(async () => pending.resolve());
  expectBoard(view, "futamoji");
  open(view);
  await settle();
  expect(radios()[1]!.checked).toBe(true);
  act(() => radios()[2]!.click());
  await settle();
  expectBoard(view, "dark");
  const key = appearanceSettingsKey(user.profileId!);
  expect(localStorage.getItem(key)).toBe('{"shogi":"dark"}');
  act(() =>
    window.dispatchEvent(
      new window.StorageEvent("storage", { key, newValue: '{"shogi":"classic"}' }),
    ),
  );
  expect(radios()[0]!.checked).toBe(true);
  expectBoard(view, "classic");
});

test.each(["有効", "通信失敗", "非会員", "本人不一致", "旧形式", "期限切れ"])(
  "表示復帰の再確認中は盤と駒を保ち、応答（%s）が届いた時点で反映する",
  async (scenario) => {
    const view = render(account(room()));
    await flush();
    reads()[0]!.respond(membership("initial-session", true, 1000));
    await settle();
    expectBoard(view, "futamoji");
    open(view);
    await settle();
    expectStorageScope(true);

    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(reads()).toHaveLength(2);
    await settle();
    expectBoard(view, "futamoji");
    expectStorageScope(true);

    const request = reads()[1]!;
    if (scenario === "通信失敗") request.reject(Error("offline"));
    else
      request.respond({
        ...membership(
          scenario === "本人不一致" ? "different-session" : "initial-session",
          scenario !== "非会員",
          scenario === "期限切れ" ? -1 : 60_000,
        ),
        ...(scenario === "旧形式" && { viewerRef: undefined }),
      });
    await settle();
    expectBoard(view, scenario === "有効" ? "futamoji" : "classic");
    expectStorageScope(scenario === "有効");
    expect(load).toHaveBeenCalledTimes(1);
    clock.advance(1000);
    expect(reads()).toHaveLength(2);
    expectBoard(view, scenario === "有効" ? "futamoji" : "classic");
  },
);

test("表示復帰の再確認中でも期限で標準に戻り、再加入で保存済みの選択に戻る", async () => {
  const view = render(account(room()));
  await flush();
  reads()[0]!.respond(membership("initial-session", true, 1000));
  await settle();
  expectBoard(view, "futamoji");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  const refreshing = reads()[1]!;
  clock.advance(999);
  expectBoard(view, "futamoji");
  clock.advance(1);
  expectBoard(view, "classic");
  expect(reads()).toHaveLength(3);
  expect(refreshing.init.signal?.aborted).toBe(true);
  refreshing.respond(membership());
  await settle();
  expectBoard(view, "classic");
  reads()[2]!.respond(membership("initial-session", false));
  await settle();
  expectBoard(view, "classic");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(reads()).toHaveLength(4);
  reads()[3]!.respond(membership());
  await settle();
  expectBoard(view, "futamoji");
  expect(localStorage.getItem(appearanceSettingsKey(user.profileId!))).toBe('{"shogi":"futamoji"}');
  rerender(view, account(room("next-room")));
  expectBoard(view, "classic");
  expect(reads()).toHaveLength(5);
});

test("別アカウント・同じアカウントの再ログインを別要求とし、遅着を捨てる", async () => {
  const view = render(account(room()));
  await flush();
  const old = reads()[0]!;
  const other = { ...user, profileId: crypto.randomUUID() };
  localStorage.setItem(appearanceSettingsKey(other.profileId), '{"shogi":"dark"}');

  advanceAccountRequestGeneration();
  rerender(view, account(room(), other, "other-session"));
  expect(old.init.signal?.aborted).toBe(true);
  expectBoard(view, "classic");
  old.respond(membership());
  await settle();
  expectBoard(view, "classic");
  expect(load).not.toHaveBeenCalled();
  reads()[1]!.respond(membership("other-session", true, recheckAfter * 4));
  await settle();
  expectBoard(view, "dark");
  open(view);
  await settle();
  clock.advance(recheckAfter);
  expect(reads()).toHaveLength(3);
  const periodic = reads()[2]!;

  advanceAccountRequestGeneration();
  rerender(view, account(room(), other, "new-session"));
  expectBoard(view, "classic");
  expect(periodic.init.signal?.aborted).toBe(true);
  periodic.respond(membership("other-session"));
  await settle();
  expectBoard(view, "classic");
  reads()[3]!.respond(membership("new-session"));
  await settle();
  expectBoard(view, "dark");

  advanceAccountRequestGeneration();
  rerender(view, account(room(), other, "new-session"));
  expectBoard(view, "classic");
  reads()[4]!.respond(membership("new-session"));
  await settle();
  expectBoard(view, "dark");
});

test("将棋では必要な30枚を準備し、盤上にない画像が1枚失敗してもセットを混在させない", async () => {
  status.mockImplementation((src) =>
    src.endsWith("/futamoji/white_horse.png") ? "error" : "ready",
  );
  const view = render(account(room("standard-room", true)));
  await flush();
  reads()[0]!.respond(membership());
  await settle();
  expect(prepare.mock.calls.filter(([src]) => src.includes("/assets/sets/futamoji/"))).toHaveLength(
    30,
  );
  expectBoard(view, "classic");
  expect(localStorage.getItem(appearanceSettingsKey(user.profileId!))).toBe('{"shogi":"futamoji"}');
});

test("準備後に駒画像の表示が失敗すると、そのページではセット全体を標準へ戻す", async () => {
  const view = render(account(room()));
  await flush();
  reads()[0]!.respond(membership());
  await settle();
  expectBoard(view, "futamoji");
  act(() => view.querySelector('[data-testid="shogi-piece"]')!.dispatchEvent(new Event("error")));
  expectBoard(view, "classic");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  reads()[1]!.respond(membership());
  await settle();
  expectBoard(view, "classic");
  expect(load).toHaveBeenCalledTimes(1);
});

test.each(["shogi", "four-shogi"] as const)(
  "%s の表示中は再確認で盤を保ち、期限より早い資格終了で標準に戻す",
  async (game) => {
    const restore = installSocket();
    try {
      const view = liveRoom(game);
      await flush();
      reads()[0]!.respond(membership("initial-session", true, recheckAfter * 4));
      await settle();
      expectBoard(view, "futamoji");

      clock.advance(recheckAfter - 1);
      expect(reads()).toHaveLength(1);
      clock.advance(1);
      expect(reads()).toHaveLength(2);
      expectBoard(view, "futamoji");
      reads()[1]!.respond(membership("initial-session", true, recheckAfter * 3));
      await settle();
      expectBoard(view, "futamoji");
      expect(load).toHaveBeenCalledTimes(1);

      clock.advance(recheckAfter);
      expect(reads()).toHaveLength(3);
      reads()[2]!.respond(membership("initial-session", false));
      await settle();
      expectBoard(view, "classic");
      clock.advance(recheckAfter * 4);
      expect(reads()).toHaveLength(3);
    } finally {
      restore();
    }
  },
);

test.each(["期限あり", "期限なし"])(
  "選択欄の再確認に応答がなければ待機を打ち切り、遅着を破棄する（%s）",
  async (term) => {
    const view = render(account(room()));
    open(view);
    const valid = membership("initial-session", true, recheckAfter * 4);
    const response = term === "期限なし" ? { ...valid, until: null } : valid;
    await flush();
    reads()[0]!.respond(response);
    await settle();
    expectBoard(view, "futamoji");
    expect(radios()).toHaveLength(3);

    clock.advance(recheckAfter);
    expect(reads()).toHaveLength(2);
    const pending = reads()[1]!;
    clock.advance(requestTimeout - 1);
    expectBoard(view, "futamoji");
    expect(radios()).toHaveLength(3);
    clock.advance(1);
    expect(pending.init.signal?.aborted).toBe(true);
    expectBoard(view, "classic");
    expect(radios()).toHaveLength(0);

    pending.respond(response);
    await settle();
    expectBoard(view, "classic");
    clock.advance(recheckAfter * 4);
    expect(reads()).toHaveLength(2);
  },
);

test("タブを隠すと開始済みの定期照会も中止し、復帰イベントが重なっても一度だけ照会する", async () => {
  const visibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
  function changeVisibility(value: DocumentVisibilityState) {
    Object.defineProperty(document, "visibilityState", { configurable: true, value });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
  const view = render(account(room()));
  open(view);
  await flush();
  reads()[0]!.respond(membership("initial-session", true, recheckAfter * 6));
  await settle();
  clock.advance(recheckAfter);
  expect(reads()).toHaveLength(2);
  const periodic = reads()[1]!;
  try {
    changeVisibility("hidden");
    expect(periodic.init.signal?.aborted).toBe(true);
    clock.advance(recheckAfter * 2);
    expect(reads()).toHaveLength(2);

    changeVisibility("visible");
    expect(reads()).toHaveLength(3);
    periodic.respond(membership("initial-session", false));
    await settle();
    expectBoard(view, "futamoji");
    reads()[2]!.reject(new Error("offline"));
    await settle();
    expectBoard(view, "classic");
    expect(radios()).toHaveLength(0);
    clock.advance(recheckAfter * 4);
    expect(reads()).toHaveLength(3);
  } finally {
    if (visibility) Object.defineProperty(document, "visibilityState", visibility);
    else Reflect.deleteProperty(document, "visibilityState");
  }
});

test.each([recheckAfter, recheckAfter + 5000])(
  "定期照会と期限（%dms）が重なると期限で標準に戻し、期限の照会を一度だけ行う",
  async (expires) => {
    const view = render(account(room()));
    open(view);
    await flush();
    reads()[0]!.respond(membership("initial-session", true, expires));
    await settle();
    clock.advance(expires - 1);
    const periodic = expires > recheckAfter ? reads()[1]! : null;
    expect(reads()).toHaveLength(periodic ? 2 : 1);
    expectBoard(view, "futamoji");

    clock.advance(1);
    expectBoard(view, "classic");
    expect(reads()).toHaveLength(periodic ? 3 : 2);
    if (periodic) {
      expect(periodic.init.signal?.aborted).toBe(true);
      periodic.respond(membership("initial-session", true, recheckAfter * 4));
      await settle();
      expectBoard(view, "classic");
    }
    reads().at(-1)!.reject(new Error("offline"));
    await settle();
    clock.advance(recheckAfter * 2);
    expect(reads()).toHaveLength(periodic ? 3 : 2);
    expectBoard(view, "classic");
  },
);

test("対局中でも盤面タブを離れると定期照会を止め、選択欄を表示すると再開する", async () => {
  const restore = installSocket();
  const matchMedia = window.matchMedia.bind(window);
  const mobile = spyOn(window, "matchMedia").mockImplementation((query) =>
    query === "(min-width: 1280px)"
      ? (Object.assign(new EventTarget(), { media: query, matches: false }) as MediaQueryList)
      : matchMedia(query),
  );
  try {
    const view = liveRoom("shogi");
    await flush();
    reads()[0]!.respond(membership("initial-session", true, recheckAfter * 5));
    await settle();
    expectBoard(view, "futamoji");

    act(() => view.querySelector<HTMLElement>('[role="tab"][data-key="room"]')!.click());
    clock.advance(recheckAfter * 2);
    expect(reads()).toHaveLength(1);
    open(view);
    await settle();
    expect(radios()).toHaveLength(3);
    clock.advance(0);
    expect(reads()).toHaveLength(2);
    const periodic = reads()[1]!;

    act(() => document.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
    await settle();
    expect(radios()).toHaveLength(0);
    expect(periodic.init.signal?.aborted).toBe(true);
    clock.advance(recheckAfter);
    expect(reads()).toHaveLength(2);
  } finally {
    mobile.mockRestore();
    restore();
  }
});

test("対局前の待機画面では、選択欄を開いていなければ定期照会しない", async () => {
  const restore = installSocket();
  try {
    const view = liveRoom("four-shogi", false);
    await flush();
    reads()[0]!.respond(membership("initial-session", true, recheckAfter * 4));
    await settle();
    expectBoard(view, "futamoji");
    clock.advance(recheckAfter * 2);
    expect(reads()).toHaveLength(1);
  } finally {
    restore();
  }
});

test.each(["公開", "本人用"])(
  "保存棋譜の盤面を表示中に資格を再確認し、早期失効で標準に戻す（%s）",
  async (kind) => {
    const match = standardSavedRound().match;
    const publicReplay = kind === "公開";
    const path = publicReplay ? `/matches/${match.id}` : `/account/matches/${match.id}`;
    const view = render(
      account(
        <BoardAppearanceProvider game="shogi" page={match.id}>
          <ShogiMatchReplayView
            match={publicReplay ? { ...match, selfPlayerId: undefined } : match}
            frames={[createShogiReplayFrame(standardInitialState())]}
          />
        </BoardAppearanceProvider>,
        user,
        "initial-session",
        true,
        path,
      ),
    );
    await flush();
    reads()[0]!.respond(membership("initial-session", true, recheckAfter * 4));
    await settle();
    expectBoard(view, "futamoji");
    clock.advance(recheckAfter);
    expect(reads()).toHaveLength(2);
    expectBoard(view, "futamoji");
    reads()[1]!.respond(membership("initial-session", false));
    await settle();
    expectBoard(view, "classic");
    clock.advance(recheckAfter * 2);
    expect(reads()).toHaveLength(2);
  },
);

test.each(["未ログイン", "ゲスト"])(
  "%s で五目並べの公開棋譜を開くと標準の盤を表示し、会員資格を照会しない",
  async (kind) => {
    const match = publicGomokuMatchDetailSchema.parse(gomokuArchive.detail);
    const viewer = kind === "ゲスト" ? { ...user, isGuest: true } : null;
    const view = render(
      account(
        <BoardAppearanceProvider game="gomoku" page={match.id}>
          <GomokuMatchReplayView match={match} />
        </BoardAppearanceProvider>,
        viewer,
        "initial-session",
        true,
        `/matches/${match.id}`,
      ),
    );
    expect(view.querySelector('[aria-label="五目並べの盤面"] svg rect')?.getAttribute("fill")).toBe(
      "#e7c48c",
    );
    await settle();
    clock.advance(recheckAfter * 2);
    open(view);
    await settle();
    clock.advance(recheckAfter * 2);
    expectStorageScope(false);
    expect(radios()).toHaveLength(0);
    expect(reads()).toHaveLength(0);
  },
);
