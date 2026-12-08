import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { useState, type ReactNode } from "react";
import { Link, MemoryRouter, Route, Routes, useNavigate, useParams } from "react-router";
import {
  publicGomokuMatchDetailSchema,
  isShogiRoom,
  roomForEntryResponse,
  type AccountProfile,
} from "@tetraboard/protocol";
import { FourShogiBoardLayout } from "@tetraboard/shogi-ui/board";
import * as shogiImages from "@tetraboard/shogi-ui/images";
import gomokuArchive from "../../../test-fixtures/matches/gomoku-on-five.json";
import { AccountLayout } from "../src/features/account/AccountSession";
import { AccountContext, useAccount } from "../src/features/account/useAccount";
import { SupporterFrameContext } from "../src/features/account/useSupporterAvatarFrame";
import { useRoomEntry } from "../src/features/lobby/useRoomEntry";
import {
  accountRequestGeneration,
  advanceAccountRequestGeneration,
} from "../src/features/account/accountRequestScope";
import { ShogiRoomAppearance } from "../src/features/room/ShogiRoomAppearance";
import { RoomInfoCard } from "../src/features/room/RoomInfo";
import { RoomLayout } from "../src/features/room/RoomLayout";
import GomokuMatchReplayView from "../src/features/room/GomokuMatchReplayView";
import FourShogiRoomDetail from "../src/features/room/FourShogiRoomDetail";
import ShogiMatchReplayView from "../src/features/room/ShogiMatchReplayView";
import ShogiRoomDetail from "../src/features/room/ShogiRoomDetail";
import { createShogiReplayFrame } from "../src/features/room/standardShogiReplayV1";
import { useActiveSupporterMembership } from "../src/features/supporter/useActiveSupporterMembership";
import { AppHeader } from "../src/shared/ui/AppHeader";
import {
  getBrowserSettingsDialogContent,
  importBrowserSettingsDialogContent,
} from "../src/shared/ui/importBrowserSettingsDialogContent";
import {
  boardAppearanceChoices,
  createAppearanceLoader,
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
import { readRoomMembershipToken, saveRoomMembershipToken } from "../src/shared/roomMembership";
import {
  focusAfterSessionInterval,
  receiveSessionNotice,
  act,
  clock,
  flush,
  press,
  render,
  requests,
  rerender,
} from "./harness";
import { guestProfile } from "./guestAccountFixtures";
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

function supporterHint(child: ReactNode) {
  return (
    <SupporterFrameContext.Provider
      value={{
        frame: undefined,
        isSupporter: true,
        available: true,
        enabled: false,
        saving: false,
        loadFailed: false,
        saveStatus: undefined,
        retry: () => {},
        save: async () => {},
      }}
    >
      {child}
    </SupporterFrameContext.Provider>
  );
}

function room(page = "shogi-room", standard = false, tab = "board") {
  const settings = standard ? standardWaitingRoom().settings : waitingShogiRoom().settings;
  return (
    <BoardAppearanceProvider game={settings.game} page={page}>
      <ShogiRoomAppearance standard={standard}>
        <RoomInfoCard roomId="12345" settings={settings}>
          {null}
        </RoomInfoCard>
        <RoomLayout
          desktop={false}
          tab={tab}
          onTabChange={() => {}}
          info={null}
          status={null}
          chat={null}
          replay={null}
          board={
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
          }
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

function expectBoardLoading(view: HTMLElement) {
  expect(view.querySelector('[data-testid="shogi-board"]')).toBeNull();
  expect(view.textContent).toContain("盤面を読み込んでいます…");
}

test.each(["確認中", "401", "503", "通信失敗", "非会員", "旧形式", "本人不一致", "期限切れ"])(
  "初回照会結果（%s）の待機が終わると標準を表示し、追加画像を読み込まない",
  async (scenario) => {
    await importBrowserSettingsDialogContent();
    const view = render(account(room()));
    open(view);
    await flush();
    expectBoardLoading(view);
    expect(radios()).toHaveLength(0);
    expectStorageScope(false);
    const request = reads()[0]!;
    expect(request.init.cache).toBe("no-store");
    switch (scenario) {
      case "確認中":
        clock.advance(requestTimeout);
        expect(request.init.signal?.aborted).toBe(true);
        request.respond(membership());
        break;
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
      if (kind === "本人未確認") expectBoardLoading(view);
      else expectBoard(view, "classic");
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
  "共通ヘッダーの選択欄は一括で読み込み、%s 後も設定とフォーカスを保つ",
  async (outcome) => {
    const pending =
      Promise.withResolvers<typeof import("../src/shared/ui/BoardAppearanceChoiceGroups")>();
    const loadChoices = mock(() => pending.promise);
    const original = boardAppearanceChoices.groups;
    boardAppearanceChoices.groups = createAppearanceLoader(loadChoices);
    try {
      const key = appearanceSettingsKey(user.profileId!);
      const view = render(account(<AppHeader homeTo="/" homeLabel="ロビー" />));
      const trigger = view.querySelector<HTMLButtonElement>('[aria-label="表示・サウンド設定"]')!;
      await act(async () => {
        trigger.dispatchEvent(
          new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }),
        );
      });
      await flush();
      expect(reads()).toHaveLength(0);
      expect(loadChoices).not.toHaveBeenCalled();
      open(view);
      await act(async () => {
        await import("../src/shared/ui/BoardAppearanceSetting");
      });
      expect(radios()).toHaveLength(0);
      expectStorageScope(false);
      expect(loadChoices).not.toHaveBeenCalled();
      expect(reads()).toHaveLength(1);

      reads()[0]!.respond(membership());
      await settle();
      expect(loadChoices).toHaveBeenCalledTimes(1);
      expect(radios()).toHaveLength(0);
      expectStorageScope(false);
      const switches = [
        ...document.querySelectorAll<HTMLInputElement>('[role="dialog"] [role="switch"]'),
      ];
      expect(switches).toHaveLength(3);
      for (const control of switches) {
        expect(control.checked).toBe(true);
        act(() => control.click());
        expect(control.checked).toBe(false);
      }
      act(() => switches[2].focus());

      await act(async () => {
        if (outcome === "404") pending.reject(new Error("404"));
        else pending.resolve(await import("../src/shared/ui/BoardAppearanceChoiceGroups"));
      });
      await settle();
      const ready = radios();
      expect(ready).toHaveLength(outcome === "404" ? 0 : 9);
      expect(document.activeElement).toBe(switches[2]);
      expectStorageScope(outcome !== "404");
      expect(switches.every((control) => !control.checked)).toBe(true);
      expect(reads()).toHaveLength(1);

      if (outcome === "遅着") {
        const groups = document.querySelectorAll('[role="dialog"] [role="radiogroup"]');
        expect(groups).toHaveLength(3);
        const cases = [
          { heading: "将棋の盤と駒", labels: ["標準", "二文字", "ダーク"] },
          { heading: "リバーシの盤と石", labels: ["標準", "ウォールナット", "スレート"] },
          { heading: "五目並べの盤と石", labels: ["標準", "青磁", "夜藍"] },
        ];
        for (const [index, group] of [...groups].entries()) {
          const [heading, grid] = group.children;
          expect(group.getAttribute("aria-labelledby")).toBe(heading.id);
          expect(heading.textContent).toBe(cases[index].heading);
          expect(grid.children).toHaveLength(3);
          for (const [option, radio] of [...grid.children].entries()) {
            const name = cases[index].labels[option];
            expect(radio.querySelector("input")?.getAttribute("aria-label")).toBe(name);
            const content = radio.querySelector('[data-slot="radio-content"]')!;
            const preview = content.querySelector(":scope > [aria-hidden=true]")!;
            const caption = preview.nextElementSibling!;
            const [control, label] = caption.children;
            expect(preview.children).toHaveLength(1);
            expect(control.getAttribute("data-slot")).toBe("radio-control");
            expect(label.textContent).toBe(name);
          }
        }

        for (const radio of [ready[1], ready[3], ready[6]]) {
          expect(radio.checked).toBe(true);
          act(() => {
            radio.focus();
            radio.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
          });
        }
        expect(ready.filter((radio) => radio.checked).map((radio) => radio.value)).toEqual([
          "dark",
          "walnut",
          "celadon",
        ]);
        expect(localStorage.getItem(key)).toBe(
          '{"shogi":"dark","reversi":"walnut","gomoku":"celadon"}',
        );
        await settle();
        expect(load.mock.calls.map(([id]) => id)).toEqual(["futamoji", "dark"]);
      } else {
        expect(localStorage.getItem(key)).toBe('{"shogi":"futamoji"}');
      }

      act(() => document.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
      clock.advance(500);
      await flush();
      expect(document.activeElement).toBe(view.querySelector('[aria-label="表示・サウンド設定"]'));
    } finally {
      boardAppearanceChoices.groups = original;
    }
  },
);

test.each([
  ["pointerenter", "有効"],
  ["focus", "非会員"],
  ["pointerdown", "打ち切り"],
] as const)(
  "Premium の入口の %s で先読みし、照会結果（%s）まで選択欄の場所を確保する",
  async (intent, outcome) => {
    const groups = await import("../src/shared/ui/BoardAppearanceChoiceGroups");
    const loadChoices = mock(async () => groups);
    const original = boardAppearanceChoices.groups;
    boardAppearanceChoices.groups = createAppearanceLoader(loadChoices);
    try {
      const view = render(account(supporterHint(<AppHeader homeTo="/" homeLabel="ロビー" />)));
      const trigger = view.querySelector<HTMLButtonElement>('[aria-label="表示・サウンド設定"]')!;
      expect(loadChoices).not.toHaveBeenCalled();
      await act(async () => {
        if (intent === "focus") trigger.focus();
        else
          trigger.dispatchEvent(
            new PointerEvent(intent === "pointerenter" ? "pointerover" : intent, {
              bubbles: true,
              pointerType: "mouse",
            }),
          );
      });
      await flush();
      expect(getBrowserSettingsDialogContent()).toBeDefined();
      expect(loadChoices).toHaveBeenCalledTimes(1);
      expect(reads()).toHaveLength(0);
      expect(document.querySelector('[role="dialog"]')).toBeNull();

      open(view);
      const dialog = document.querySelector('[role="dialog"]')!;
      const placeholder = dialog.querySelector('[aria-label="盤の外観を読み込んでいます"]')!;
      expect(
        [...placeholder.children].map((group) => group.firstElementChild?.textContent),
      ).toEqual(["将棋の盤と駒", "リバーシの盤と石", "五目並べの盤と石"]);
      expect(dialog.querySelectorAll('[role="switch"]')).toHaveLength(3);
      expectStorageScope(true);
      expect(dialog.querySelector("img")).toBeNull();
      expect(radios()).toHaveLength(0);
      const request = reads()[0]!;
      if (outcome === "打ち切り") {
        clock.advance(requestTimeout - 1);
        expect(placeholder.isConnected).toBe(true);
        clock.advance(1);
        expect(request.init.signal?.aborted).toBe(true);
        request.respond(membership());
      } else {
        request.respond(membership(undefined, outcome === "有効"));
      }
      await settle();
      expect(placeholder.isConnected).toBe(false);
      expect(radios()).toHaveLength(outcome === "有効" ? 9 : 0);
      expectStorageScope(outcome === "有効");
      expect(loadChoices).toHaveBeenCalledTimes(1);
    } finally {
      boardAppearanceChoices.groups = original;
    }
  },
);

test.each(["ルーム", "保存棋譜"])(
  "%s では資格の照会中と選択欄の取得中に対応する系統の場所を確保する",
  async (page) => {
    const pending =
      Promise.withResolvers<typeof import("../src/shared/ui/BoardAppearanceChoiceGroups")>();
    const loadChoices = mock(() => pending.promise);
    const original = boardAppearanceChoices.groups;
    boardAppearanceChoices.groups = createAppearanceLoader(loadChoices);
    try {
      const match = standardSavedRound().match;
      const replay = page === "保存棋譜";
      const view = render(
        replay
          ? account(
              supporterHint(
                <BoardAppearanceProvider game="shogi" page={match.id}>
                  <ShogiMatchReplayView
                    match={match}
                    frames={[createShogiReplayFrame(standardInitialState())]}
                  />
                </BoardAppearanceProvider>,
              ),
              user,
              "initial-session",
              true,
              `/account/matches/${match.id}`,
            )
          : account(supporterHint(room())),
      );
      await act(async () => {
        view
          .querySelector<HTMLButtonElement>('[aria-label="表示・サウンド設定"]')!
          .dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      });
      await flush();
      expect(loadChoices).toHaveBeenCalledTimes(1);
      open(view);
      await act(async () => {
        await Promise.all([
          import("../src/shared/BoardAppearanceVerification"),
          import("../src/shared/ui/BoardAppearanceSetting"),
        ]);
      });
      const placeholder = () => document.querySelector('[aria-label="盤の外観を読み込んでいます"]');
      expect(placeholder()?.children).toHaveLength(1);
      expect(placeholder()?.firstElementChild?.firstElementChild?.textContent).toBe("将棋の盤と駒");
      expectStorageScope(true);
      reads()[0]!.respond(membership());
      await settle();
      expectBoard(view, "futamoji");
      expect(loadChoices).toHaveBeenCalledTimes(1);
      expect(radios()).toHaveLength(0);
      expect(placeholder()?.children).toHaveLength(1);
      expectStorageScope(true);
      expect(document.querySelectorAll('[role="dialog"] [role="switch"]')).toHaveLength(3);
      expect(reads()).toHaveLength(1);
      await act(async () =>
        pending.resolve(await import("../src/shared/ui/BoardAppearanceChoiceGroups")),
      );
      expect(placeholder()).toBeNull();
      expect(radios()).toHaveLength(3);
      expectStorageScope(true);
    } finally {
      boardAppearanceChoices.groups = original;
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

function LobbyRoomEntry() {
  const entry = useRoomEntry("four-shogi");
  const account = useAccount();
  return (
    <>
      <AppHeader homeTo="/" homeLabel="ロビー" />
      <output>{account.user?.name}</output>
      <button type="button" onClick={() => void entry.submitRoom("create")}>
        ルームを作る
      </button>
    </>
  );
}

test.each(["initial-session", "new-session"])(
  "CPU待機室への入室では確認したセッション（%s）に応じて再照会中の盤を表示する",
  async (viewerRef) => {
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
    const waiting = waitingShogiRoom();
    const view = render(
      <MemoryRouter>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route path="/" element={<LobbyRoomEntry />} />
            <Route path="/rooms/:id" element={room()} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    sessions()[0]!.respond({ user }, 200, headers);
    await flush();
    open(view);
    await flush();
    reads()[0]!.respond(membership());
    await settle();
    const prepared = prepare.mock.calls.filter(([src]) => src.includes("/assets/sets/"));
    expect(prepared.length).toBeGreaterThan(0);
    expect(load).toHaveBeenCalledTimes(1);
    act(() => document.querySelector<HTMLButtonElement>('button[aria-label="閉じる"]')!.click());
    press(view, "ルームを作る");
    sessions()[1]!.respond({ user }, 200, { "X-Supporter-Viewer-Ref": viewerRef });
    await flush();
    requests
      .find(({ url }) => url === "/api/rooms?snapshot=1")!
      .respond(
        { room: roomForEntryResponse(waiting), membership: { ...hostMembership, token } },
        201,
      );
    await settle();
    expect(sessions()).toHaveLength(2);
    expect(reads()).toHaveLength(2);
    if (viewerRef === "initial-session") {
      expectBoard(view, "futamoji");
      expect(prepare.mock.calls.filter(([src]) => src.includes("/assets/sets/"))).toEqual(prepared);
      reads()[1]!.respond({}, 503);
      await settle();
      expectBoard(view, "classic");
    } else {
      expectBoard(view, "classic");
      reads()[1]!.respond(membership(viewerRef));
      await settle();
      expectBoard(view, "futamoji");
    }
  },
);

test("入室セッションの遅着は、後から確認した本人を上書きしない", async () => {
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/" element={<LobbyRoomEntry />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  const headers = (viewerRef: string) => ({ "X-Supporter-Viewer-Ref": viewerRef });
  sessions()[0]!.respond({ user }, 200, headers("initial-session"));
  await flush();
  press(view, "ルームを作る");
  focusAfterSessionInterval();
  const other = { ...user, name: "交代後", profileId: crypto.randomUUID() };
  sessions()[2]!.respond({ user: other }, 200, headers("other-session"));
  await flush();
  sessions()[1]!.respond({ user }, 200, headers("initial-session"));
  await flush();
  expect(view.querySelector("output")?.textContent).toBe(other.name);
  expect(requests.some(({ url }) => url === "/api/rooms?snapshot=1")).toBe(false);
});

test.each([
  { first: "セッション", confirmedRef: "initial-session", joined: true },
  { first: "入室", confirmedRef: "initial-session", joined: true },
  { first: "入室", confirmedRef: "new-session", joined: false },
])(
  "入室送信後のフォーカス確認を照合する（$first が先着、$confirmedRef）",
  async ({ first, confirmedRef, joined }) => {
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const headers = (viewerRef: string) => ({ "X-Supporter-Viewer-Ref": viewerRef });
    const waiting = waitingShogiRoom();
    const view = render(
      <MemoryRouter>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route path="/" element={<LobbyRoomEntry />} />
            <Route path="/rooms/:id" element={<p>入室済み</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    sessions()[0]!.respond({ user }, 200, headers("initial-session"));
    await flush();
    press(view, "ルームを作る");
    sessions()[1]!.respond({ user }, 200, headers("initial-session"));
    await flush();
    const creates = () => requests.filter(({ url }) => url === "/api/rooms?snapshot=1");
    const respondToEntry = () =>
      creates()[0]!.respond(
        { room: roomForEntryResponse(waiting), membership: { ...hostMembership, token } },
        201,
      );
    focusAfterSessionInterval();
    if (first === "入室") {
      respondToEntry();
      await flush();
      expect(readRoomMembershipToken(waiting.id)).toBeNull();
      expect(view.textContent).not.toContain("入室済み");
    }
    sessions()[2]!.respond({ user }, 200, headers(confirmedRef));
    await flush();
    if (first === "セッション") respondToEntry();
    await flush();
    expect(readRoomMembershipToken(waiting.id)).toBe(joined ? token : null);
    expect(view.textContent?.includes("入室済み")).toBe(joined);
    expect(creates()).toHaveLength(1);
    expect(sessions()).toHaveLength(3);
  },
);

test("初参加ゲストは自分のセッション確定後に待機室を作成できる", async () => {
  localStorage.setItem("tetraboard:guest-name", "参加者");
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const waiting = waitingShogiRoom();
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/" element={<LobbyRoomEntry />} />
          <Route path="/rooms/:id" element={<p>入室済み</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user: null });
  await flush();
  press(view, "ルームを作る");
  sessions()[1]!.respond({ user: null });
  await flush();
  const guest = guestProfile("参加者");
  requests.find(({ url }) => url === "/api/account/guest")!.respond(guest, 201);
  await flush();
  sessions()[2]!.respond({ user: guest });
  await flush();
  const create = requests.find(({ url }) => url === "/api/rooms?snapshot=1")!;
  expect(JSON.parse(String(create.init.body)).name).toBe(guest.name);
  create.respond(
    { room: roomForEntryResponse(waiting), membership: { ...hostMembership, token } },
    201,
  );
  await flush();
  expect(view.textContent).toContain("入室済み");
  expect(readRoomMembershipToken(waiting.id)).toBe(token);
});

test.each(["期限切れ", "ログアウト", "別セッション"])(
  "駒セットの取得中に%sが確定すると遅着後も画像を新規取得しない",
  async (outcome) => {
    const pending = Promise.withResolvers<shogiImages.ShogiSprites>();
    load.mockReturnValueOnce(pending.promise);
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const view = render(
      <MemoryRouter>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route path="/" element={room()} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    sessions()[0]!.respond({ user }, 200, { "X-Supporter-Viewer-Ref": "initial-session" });
    await flush();
    reads()[0]!.respond(membership("initial-session", true, 1_000));
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expectBoardLoading(view);
    if (outcome === "期限切れ") clock.advance(1_000);
    else {
      focusAfterSessionInterval();
      sessions()[1]!.respond({ user: outcome === "ログアウト" ? null : user }, 200, {
        "X-Supporter-Viewer-Ref": "new-session",
      });
      await flush();
      if (outcome === "別セッション") reads()[1]!.respond(membership("new-session", false));
    }
    await flush();
    expectBoard(view, "classic");
    const prepared = prepare.mock.calls.length;
    await act(async () => pending.resolve(shogiImages.classicSprites));
    expect(prepare.mock.calls).toHaveLength(prepared);
    expectBoard(view, "classic");
  },
);

test("通常の復帰では本人の照会中も適用済みの盤だけを期限まで保つ", async () => {
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/" element={room()} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user }, 200, headers);
  await settle();
  clock.elapseWallTime(60_000);
  reads()[0]!.respond(membership("initial-session", true, 1000));
  await settle();
  open(view);
  await settle();
  expect(radios()[1]!.checked).toBe(true);

  act(() => document.dispatchEvent(new Event("visibilitychange")));
  const oldMembership = reads()[1]!;
  act(() => window.dispatchEvent(new Event("focus")));
  receiveSessionNotice(null);
  expectBoard(view, "futamoji");
  expect(radios()).toHaveLength(0);
  expect(sessions()[1]!.init.signal?.aborted).toBe(true);
  expect(oldMembership.init.signal?.aborted).toBe(true);
  sessions()[1]!.respond({ user: null });
  oldMembership.respond(membership());
  await settle();
  clock.advance(999);
  expectBoard(view, "futamoji");
  clock.advance(1);
  expectBoard(view, "classic");
  expect(radios()).toHaveLength(0);
  expect(localStorage.getItem(appearanceSettingsKey(user.profileId!))).toBe('{"shogi":"futamoji"}');

  sessions()[2]!.respond({ user }, 200, headers);
  await settle();
  expectBoard(view, "classic");
  reads()[2]!.respond(membership());
  await settle();
  expectBoard(view, "futamoji");
});

test("復帰と別タブからの再確認が重なっても最初の本人照会から10秒で外観の保持を打ち切る", async () => {
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/" element={room()} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user }, 200, headers);
  await settle();
  clock.elapseWallTime(60_000);
  reads()[0]!.respond(membership());
  await settle();
  expectBoard(view, "futamoji");

  act(() => window.dispatchEvent(new Event("focus")));
  clock.advance(requestTimeout - 1);
  receiveSessionNotice(null);
  expectBoard(view, "futamoji");
  clock.advance(1);
  expectBoard(view, "classic");
  receiveSessionNotice(crypto.randomUUID());
  sessions()[1]!.respond({ user }, 200, headers);
  sessions()[2]!.respond({ user }, 200, headers);
  await settle();
  expectBoard(view, "classic");
  sessions()[3]!.respond({}, 503);
  await settle();
  expectBoard(view, "classic");
});

test("同じ本人を確認できても資格の応答を待つ間は最初の復帰から10秒で標準に戻す", async () => {
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/" element={room()} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user }, 200, headers);
  await settle();
  clock.elapseWallTime(60_000);
  reads()[0]!.respond(membership());
  await settle();
  open(view);
  await settle();

  act(() => window.dispatchEvent(new Event("focus")));
  clock.advance(7_000);
  sessions()[1]!.respond({ user }, 200, headers);
  await settle();
  expectBoard(view, "futamoji");
  clock.advance(2_999);
  expectBoard(view, "futamoji");
  clock.advance(1);
  expectBoard(view, "classic");
  expect(radios()).toHaveLength(0);
  reads()[1]!.respond(membership());
  await settle();
  expectBoard(view, "futamoji");
  expect(radios()[1]!.checked).toBe(true);
});

test("盤のタブを表示する前に準備した外観は本人の再確認中に適用しない", async () => {
  function HiddenBoard() {
    const [tab, setTab] = useState("room");
    return (
      <>
        <button type="button" onClick={() => setTab("board")}>
          盤面を開く
        </button>
        {room("shogi-room", false, tab)}
      </>
    );
  }
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/" element={<HiddenBoard />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user }, 200, headers);
  await settle();
  reads()[0]!.respond(membership());
  await settle();
  expect(prepare).toHaveBeenCalled();
  focusAfterSessionInterval();
  press(view, "盤面を開く");
  expectBoard(view, "classic");
  sessions()[1]!.respond({ user }, 200, headers);
  await settle();
  expectBoard(view, "classic");
  reads()[1]!.respond(membership());
  await settle();
  expectBoard(view, "futamoji");
});

test.each(["盤", "共通ヘッダー"])(
  "%sの設定は復帰後の新しい資格応答を待ち、盤には適用済みの駒を表示する",
  async (settings) => {
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
    const view = render(
      <MemoryRouter>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route
              path="/"
              element={
                <>
                  {settings === "共通ヘッダー" && <AppHeader homeTo="/" homeLabel="ロビー" />}
                  {room()}
                </>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    sessions()[0]!.respond({ user }, 200, headers);
    await settle();
    clock.elapseWallTime(60_000);
    reads()[0]!.respond(membership());
    await settle();
    open(view);
    await settle();
    expect(radios()[1]!.checked).toBe(true);
    expectBoard(view, "futamoji");
    const piece = view.querySelector('[data-testid="shogi-piece"]');
    const prepared = prepare.mock.calls.length;

    act(() => document.dispatchEvent(new Event("visibilitychange")));
    const oldMembership = reads()[1]!;
    act(() => window.dispatchEvent(new Event("focus")));
    const key = appearanceSettingsKey(user.profileId!);
    const changed = '{"shogi":"dark"}';
    localStorage.setItem(key, changed);
    act(() => window.dispatchEvent(new window.StorageEvent("storage", { key, newValue: changed })));
    await settle();
    expect(radios()).toHaveLength(0);
    expectBoard(view, "futamoji");

    sessions()[1]!.respond({ user }, 200, headers);
    await settle();
    expect(reads()).toHaveLength(3);
    expect(oldMembership.init.signal?.aborted).toBe(true);
    oldMembership.respond(membership());
    await settle();
    expect(radios()).toHaveLength(0);
    expectStorageScope(false);
    expectBoard(view, "futamoji");
    expect(view.querySelector('[data-testid="shogi-piece"]')).toBe(piece);
    expect(load.mock.calls.map(([appearance]) => appearance)).toEqual(["futamoji"]);
    expect(prepare.mock.calls).toHaveLength(prepared);
    expect(localStorage.getItem(key)).toBe(changed);

    reads()[2]!.respond(membership());
    await settle();
    expect(radios()[2]!.checked).toBe(true);
    expectStorageScope(true);
    expectBoard(view, "dark");
    expect(localStorage.getItem(key)).toBe(changed);
  },
);

test("本人の照会中に別のルームを開いて戻ると以前の盤を表示しない", async () => {
  function BoardRoute() {
    const { page } = useParams();
    return (
      <>
        <Link to="/rooms/12345">最初のルーム</Link>
        <Link to="/rooms/12346">別のルーム</Link>
        {room(page)}
      </>
    );
  }
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
  const view = render(
    <MemoryRouter initialEntries={["/rooms/12345"]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/rooms/:page" element={<BoardRoute />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user }, 200, headers);
  await settle();
  clock.elapseWallTime(60_000);
  reads()[0]!.respond(membership());
  await settle();
  act(() => window.dispatchEvent(new Event("focus")));
  expectBoard(view, "futamoji");
  act(() => view.querySelector<HTMLAnchorElement>('[href="/rooms/12346"]')!.click());
  expectBoardLoading(view);
  act(() => view.querySelector<HTMLAnchorElement>('[href="/rooms/12345"]')!.click());
  expectBoardLoading(view);
  sessions()[1]!.respond({ user: null });
  await settle();
  expectBoard(view, "classic");
});

test.each(["同プロフィールの別セッション", "別プロフィール", "ログアウト"])(
  "通常の復帰後に%sが確定したら元の外観を破棄する",
  async (outcome) => {
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
    const view = render(
      <MemoryRouter>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route path="/" element={room()} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    sessions()[0]!.respond({ user }, 200, headers);
    await settle();
    clock.elapseWallTime(60_000);
    reads()[0]!.respond(membership());
    await settle();
    act(() => window.dispatchEvent(new Event("focus")));
    expectBoard(view, "futamoji");
    const viewerRef =
      outcome === "同プロフィールの別セッション" ? "other-session" : "initial-session";
    const viewer =
      outcome === "ログアウト"
        ? null
        : outcome === "別プロフィール"
          ? { ...user, profileId: crypto.randomUUID() }
          : user;
    sessions()[1]!.respond({ user: viewer }, 200, { "X-Supporter-Viewer-Ref": viewerRef });
    await settle();
    expectBoard(view, "classic");
    if (viewer) {
      reads()[1]!.respond(membership(viewerRef, false));
      await settle();
      expectBoard(view, "classic");
    }
    expect(localStorage.getItem(appearanceSettingsKey(user.profileId!))).toBe(
      '{"shogi":"futamoji"}',
    );
  },
);

test("ブラウザの履歴キャッシュ復元では同じ本人参照でも資格と素材を待つ", async () => {
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/" element={room()} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  expectBoardLoading(view);
  sessions()[0]!.respond({ user }, 200, headers);
  await settle();
  expectBoardLoading(view);
  reads()[0]!.respond(membership());
  await settle();
  expectBoard(view, "futamoji");

  act(() => window.dispatchEvent(new Event("pageshow")));
  expectBoard(view, "futamoji");
  expect(sessions()).toHaveLength(1);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  const oldMembership = reads()[1]!;
  act(() => window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true })));
  expectBoardLoading(view);
  act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  expectBoardLoading(view);
  focusAfterSessionInterval();
  expect(sessions()).toHaveLength(2);
  sessions()[1]!.respond({ user }, 200, headers);
  await settle();
  expectBoardLoading(view);
  expect(oldMembership.init.signal?.aborted).toBe(true);
  oldMembership.respond(membership());
  await settle();
  expectBoardLoading(view);
  const decoded = Promise.withResolvers<void>();
  prepare.mockReturnValue(decoded.promise);
  reads()[2]!.respond(membership());
  await settle();
  expectBoardLoading(view);
  await act(async () => decoded.resolve());
  await settle();
  expectBoard(view, "futamoji");
});

test("履歴復元後のロビーで設定を閉じて開き直すと資格を再照会する", async () => {
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/" element={<AppHeader homeTo="/" homeLabel="ロビー" />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user }, 200, headers);
  await settle();
  open(view);
  await settle();
  reads()[0]!.respond(membership());
  await settle();
  expect(radios()[1]!.checked).toBe(true);

  act(() => window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true })));
  act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  sessions()[1]!.respond({ user }, 200, headers);
  await settle();
  expect(reads()).toHaveLength(2);
  expect(radios()).toHaveLength(0);

  act(() => document.querySelector<HTMLButtonElement>('button[aria-label="閉じる"]')!.click());
  await settle();
  expect(reads()[1]!.init.signal?.aborted).toBe(true);
  clock.advance(requestTimeout);
  open(view);
  await settle();
  expect(reads()).toHaveLength(3);
  reads()[1]!.respond(membership("initial-session", false));
  reads()[2]!.respond(membership());
  await settle();
  expect(radios()[1]!.checked).toBe(true);
});

test.each([
  ["再読み込み", "本人確認済み"],
  ["履歴復元", "本人確認済み"],
  ["履歴復元", "本人確認中"],
])(
  "%sの盤とヘッダーで資格照会を共有し、フォーカスが重なっても最初の10秒で打ち切る（%s）",
  async (start, lastFocus) => {
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
    const view = render(
      <MemoryRouter>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route
              path="/"
              element={
                <>
                  <AppHeader homeTo="/" homeLabel="ロビー" />
                  {room()}
                </>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    open(view);
    if (start === "履歴復元") {
      sessions()[0]!.respond({ user: null });
      await settle();
      expectBoard(view, "classic");
      act(() => window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true })));
      act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    }
    sessions().at(-1)!.respond({ user }, 200, headers);
    await settle();
    expectBoardLoading(view);
    expect(reads()).toHaveLength(1);

    for (const count of [2, 3]) {
      clock.advance(4_500);
      const previous = reads().at(-1)!;
      focusAfterSessionInterval();
      const confirm = count === 2 || lastFocus === "本人確認済み";
      if (confirm) sessions().at(-1)!.respond({ user }, 200, headers);
      await settle();
      expect(previous.init.signal?.aborted).toBe(true);
      expect(reads()).toHaveLength(confirm ? count : count - 1);
      expectBoardLoading(view);
    }
    clock.advance(999);
    expectBoardLoading(view);
    clock.advance(1);
    expect(reads().every(({ init }) => init.signal?.aborted)).toBe(true);
    expectBoard(view, "classic");
    expect(radios()).toHaveLength(0);
    if (lastFocus === "本人確認中") {
      sessions().at(-1)!.respond({ user }, 200, headers);
      await settle();
    }
    for (const request of reads()) request.respond(membership());
    await settle();
    expectBoard(view, "classic");
    expect(radios()).toHaveLength(0);
  },
);

test.each(["room", "chat"])(
  "スマホの%sタブで資格期限が早まると、再確認中の盤にも新しい期限が適用される",
  async (hiddenTab) => {
    function TabbedBoard() {
      const [tab, setTab] = useState("board");
      return (
        <>
          <button type="button" onClick={() => setTab(hiddenTab)}>
            別のタブを開く
          </button>
          <button type="button" onClick={() => setTab("board")}>
            盤面を開く
          </button>
          {room("shogi-room", false, tab)}
        </>
      );
    }
    const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
    const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
    const view = render(
      <MemoryRouter>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route path="/" element={<TabbedBoard />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    sessions()[0]!.respond({ user }, 200, headers);
    await settle();
    clock.elapseWallTime(60_000);
    reads()[0]!.respond(membership());
    await settle();
    expectBoard(view, "futamoji");

    press(view, "別のタブを開く");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    reads()[1]!.respond(membership("initial-session", true, 1_000));
    await settle();
    act(() => window.dispatchEvent(new Event("focus")));
    press(view, "盤面を開く");
    expectBoard(view, "futamoji");
    clock.advance(999);
    expectBoard(view, "futamoji");
    clock.advance(1);
    expectBoard(view, "classic");
    expect(localStorage.getItem(appearanceSettingsKey(user.profileId!))).toBe(
      '{"shogi":"futamoji"}',
    );
  },
);

test("履歴キャッシュ復元後に画面を離れ、通常の戻る操作で標準の盤をすぐ表示する", async () => {
  function Navigation() {
    const navigate = useNavigate();
    return (
      <>
        <Link to="/other">別の画面</Link>
        <button type="button" onClick={() => void navigate(-1)}>
          前の画面に戻る
        </button>
      </>
    );
  }
  localStorage.setItem(appearanceSettingsKey(user.profileId!), '{"shogi":"classic"}');
  const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
  const headers = { "X-Supporter-Viewer-Ref": "initial-session" };
  const view = render(
    <MemoryRouter>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route
            path="/"
            element={
              <>
                <Navigation />
                {room()}
              </>
            }
          />
          <Route path="/other" element={<Navigation />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  sessions()[0]!.respond({ user }, 200, headers);
  await settle();
  reads()[0]!.respond(membership("initial-session", false));
  await settle();
  expectBoard(view, "classic");

  act(() => window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true })));
  act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  sessions()[1]!.respond({ user }, 200, headers);
  await settle();
  expectBoardLoading(view);
  reads()[1]!.respond(membership("initial-session", false));
  await settle();
  expectBoard(view, "classic");

  act(() => view.querySelector<HTMLAnchorElement>('[href="/other"]')!.click());
  await settle();
  press(view, "前の画面に戻る");
  await settle();
  expect(reads()).toHaveLength(3);
  expectBoard(view, "classic");
});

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
  expectBoardLoading(view);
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
  expectBoard(view, "futamoji");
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
  expectBoardLoading(view);
  old.respond(membership());
  await settle();
  expectBoardLoading(view);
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
  rerender(view, account(room("four-player-room")));
  await settle();
  expectBoard(view, "futamoji");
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

test.each([
  ["タイマー", "資格期限", recheckAfter + 5_000],
  ["タイマー", "通信上限", recheckAfter + requestTimeout + 5_000],
  ["通信応答", "資格期限", recheckAfter + 5_000],
  ["通信応答", "通信上限", recheckAfter + requestTimeout + 5_000],
])(
  "定期照会の%sが両方の期限より遅れたら先に到達した%sを処理する",
  async (trigger, first, expires) => {
    const view = render(account(room()));
    open(view);
    await flush();
    reads()[0]!.respond(membership("initial-session", true, expires));
    await settle();
    clock.advance(recheckAfter);
    expectBoard(view, "futamoji");
    expect(reads()).toHaveLength(2);
    const periodic = reads()[1]!;

    const delay = requestTimeout + 6_000;
    if (trigger === "タイマー") {
      clock.advance(delay, { delayed: true });
      expectBoard(view, "classic");
      expect(periodic.init.signal?.aborted).toBe(true);
    } else {
      clock.now += delay;
    }
    const renewed = membership("initial-session", true, recheckAfter * 4);
    periodic.respond(renewed);
    await settle();
    expectBoard(view, "classic");
    expect(radios()).toHaveLength(0);
    if (first === "資格期限") {
      expect(reads()).toHaveLength(3);
      reads()[2]!.respond(renewed);
      await settle();
      expectBoard(view, "futamoji");
      expect(radios()).toHaveLength(3);
    } else {
      clock.advance(recheckAfter * 2);
      expect(reads()).toHaveLength(2);
      expectBoard(view, "classic");
    }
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

test.each([
  { destination: "同じロビー", prepares: 30 },
  { destination: "お知らせ", prepares: 0 },
  { destination: "四人将棋の部屋", prepares: 18 },
  { destination: "選び直し", prepares: 0 },
])(
  "駒セットの遅着は現在の表示先に必要な分だけ取得する（$destination）",
  async ({ destination, prepares }) => {
    localStorage.setItem(appearanceSettingsKey(user.profileId!), '{"shogi":"classic"}');
    const sprites = await shogiImages.loadShogiSprites("futamoji");
    const pending = Promise.withResolvers<shogiImages.ShogiSprites>();
    load.mockClear();
    load.mockReturnValueOnce(pending.promise);
    const view = render(
      <MemoryRouter initialEntries={["/games/shogi"]}>
        <Routes>
          <Route element={<AccountLayout />}>
            <Route
              path="/games/shogi"
              element={
                <>
                  <AppHeader homeTo="/" homeLabel="ロビー" />
                  <Link to="/updates">お知らせへ</Link>
                  <Link to="/rooms/12345">四人将棋へ</Link>
                </>
              }
            />
            <Route path="/updates" element={<p>お知らせを表示中</p>} />
            <Route path="/rooms/:id" element={room()} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    requests
      .find(({ url }) => url === "/api/account/session")!
      .respond({ user }, 200, { "X-Supporter-Viewer-Ref": "initial-session" });
    await flush();
    open(view);
    await flush();
    reads()[0]!.respond(membership());
    await settle();
    act(() =>
      radios()
        .find((radio) => radio.getAttribute("aria-label") === "二文字")!
        .click(),
    );
    await flush();
    expect(load.mock.calls.map(([id]) => id)).toEqual(["futamoji"]);

    if (destination === "選び直し") {
      act(() =>
        radios()
          .find((radio) => radio.getAttribute("aria-label") === "ダーク")!
          .click(),
      );
      await flush();
    }
    act(() => document.querySelector<HTMLButtonElement>('button[aria-label="閉じる"]')!.click());
    if (destination === "お知らせ" || destination === "四人将棋の部屋") {
      act(() =>
        view
          .querySelector<HTMLAnchorElement>(
            destination === "お知らせ" ? 'a[href="/updates"]' : 'a[href="/rooms/12345"]',
          )!
          .click(),
      );
      await flush();
    }
    await act(async () => pending.resolve(sprites));
    await settle();
    expect(
      prepare.mock.calls.filter(([src]) => src.includes("/assets/sets/futamoji/")),
    ).toHaveLength(prepares);
    if (destination === "お知らせ") expect(view.textContent).toContain("お知らせを表示中");
    if (destination === "四人将棋の部屋") expectBoard(view, "futamoji");
  },
);
