import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import type { FourReversiRoom, RoomMembership } from "@tetraboard/protocol";
import RoomDetail from "../src/features/room/FourReversiRoomDetail";
import { saveRoomMembershipToken } from "../src/shared/roomMembership";
import { replayMatch } from "../test/fixtures/matchReplayFixtures";
import {
  membership,
  now,
  playerIds,
  playingRoom,
  token,
  waitingRoom,
} from "../test/fixtures/rooms";
import { act, clock, flush, press, render, requests, wrap } from "./harness";
import { installSocket, Socket } from "./socket";

const desktopQuery = "(min-width: 1280px)";
const hostId = membership.playerId;
const nextHostId = playerIds[1]!;
const primaryActions = ["不具合・ご意見", "ルームを共有"];
const waitActions = ["参加を通知する", "ルーム設定"];
const notificationDescriptor = Object.getOwnPropertyDescriptor(window, "Notification");
const requestPermission = mock(async () => "default" as const);
class BrowserNotification {
  static permission = "default";
  static requestPermission = requestPermission;
}
let restoreSocket: () => void;
let media: EventTarget & { matches: boolean };
let matchMedia: ReturnType<typeof spyOn<typeof window, "matchMedia">>;

beforeEach(() => {
  restoreSocket = installSocket();
  requestPermission.mockClear();
  Object.defineProperty(window, "Notification", {
    configurable: true,
    value: BrowserNotification,
  });
  media = Object.assign(new window.EventTarget(), { matches: true });
  const nativeMatchMedia = window.matchMedia.bind(window);
  matchMedia = spyOn(window, "matchMedia").mockImplementation((query) =>
    query === desktopQuery ? (media as MediaQueryList) : nativeMatchMedia(query),
  );
});

afterEach(() => {
  matchMedia.mockRestore();
  restoreSocket();
  if (notificationDescriptor) Object.defineProperty(window, "Notification", notificationDescriptor);
  else Reflect.deleteProperty(window, "Notification");
});

function broadcast(socket: Socket, room: FourReversiRoom, hostPlayerId: string | null) {
  socket.receive({
    type: "room.snapshot",
    room,
    presence: { hostPlayerId, connectedPlayerIds: room.players.map((player) => player.id) },
    serverNowMs: room.publicUpdatedAtMs,
  });
}

function mount(room: FourReversiRoom, member: RoomMembership | null = membership) {
  if (member) saveRoomMembershipToken(room.id, token);
  const view = render(
    wrap()(
      <RoomDetail
        initialRoom={room}
        initialMembership={member}
        initialServerNowMs={now}
        initialPresence={{ hostPlayerId: hostId, connectedPlayerIds: playerIds }}
        invited={false}
      />,
    ),
  );
  const socket = Socket.instances.at(-1)!;
  socket.open();
  broadcast(socket, room, hostId);
  if (member) socket.receive({ type: "room.authenticated", membership: member });
  return { view, socket, info: view.querySelector<HTMLElement>('section[aria-label="ルーム"]')! };
}

function actionButtons(info: HTMLElement) {
  return [...info.querySelectorAll("button")].filter((button) => button.textContent?.trim());
}

function buttonLabels(info: HTMLElement) {
  return actionButtons(info).map((button) => button.textContent?.trim());
}

function closeDialog() {
  act(() =>
    document.querySelector<HTMLButtonElement>('[role="dialog"] [aria-label="閉じる"]')!.click(),
  );
}

test("PCの見出しは保存名の配信・削除と現在のホストに追従し、タブでは名前を別段に戻す", async () => {
  const room = waitingRoom();
  const { view, info, socket } = mount(room);
  const heading = () => info.querySelector("h1")?.textContent;
  const name = "あいうえおかきくけこさしすせそたちつてと";
  expect(heading()).toBe(`${room.players[0]!.name}の部屋`);

  broadcast(socket, { ...room, roomName: name, publicUpdatedAtMs: now + 1 }, hostId);
  expect(heading()).toBe(name);
  expect(info.textContent?.split(name)).toHaveLength(2);
  expect(info.textContent).toContain(`#${room.id}`);
  expect(info.querySelector('button[aria-label="表示・サウンド設定"]')).not.toBeNull();

  broadcast(socket, { ...room, roomName: "変更した名前", publicUpdatedAtMs: now + 2 }, nextHostId);
  expect(heading()).toBe("変更した名前");
  expect(info.textContent).not.toContain(name);

  broadcast(socket, { ...room, publicUpdatedAtMs: now + 3 }, nextHostId);
  expect(heading()).toBe(`${room.players[1]!.name}の部屋`);
  broadcast(socket, { ...room, publicUpdatedAtMs: now + 4 }, hostId);
  expect(heading()).toBe(`${room.players[0]!.name}の部屋`);

  const retiredPlayers = room.players.map((player) =>
    player.kind === "human" && player.id === nextHostId
      ? { ...player, retired: true as const }
      : player,
  );
  broadcast(socket, { ...room, players: retiredPlayers, publicUpdatedAtMs: now + 5 }, nextHostId);
  expect(heading()).toBe("ホストなしの部屋");
  broadcast(socket, { ...room, publicUpdatedAtMs: now + 6 }, null);
  expect(heading()).toBe("ホストなしの部屋");

  broadcast(socket, { ...room, roomName: name, publicUpdatedAtMs: now + 7 }, hostId);
  act(() => {
    media.matches = false;
    media.dispatchEvent(new Event("change"));
  });
  const roomTab = [...view.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (tab) => tab.textContent === "ルーム",
  )!;
  act(() => roomTab.click());
  await flush();
  const panel = view.querySelector<HTMLElement>('[role="tabpanel"]:not([inert])')!;
  expect(panel.querySelector("h1")?.textContent).toBe("ルーム情報");
  expect(panel.querySelector("p")?.textContent).toBe(name);
  expect(panel.textContent?.split(name)).toHaveLength(2);
  expect(buttonLabels(panel)).toEqual([...primaryActions, ...waitActions, "退室"]);

  act(() => {
    media.matches = true;
    media.dispatchEvent(new Event("change"));
  });
  expect(view.querySelector('section[aria-label="ルーム"] h1')?.textContent).toBe(name);
  expect(view.querySelectorAll("h1")).toHaveLength(1);
});

test("PCの待機ホストはフィードバック・共有・通知・設定を操作し、待機中は直接退室する", async () => {
  const { info } = mount(waitingRoom());
  expect(buttonLabels(info)).toEqual([...primaryActions, ...waitActions, "退室"]);
  const [feedback, share, notice, settings, leave] = actionButtons(info);
  expect(actionButtons(info).every((button) => !button.disabled)).toBe(true);

  for (const [button, title] of [
    [feedback!, "不具合・ご意見"],
    [share!, "ルームを共有"],
    [settings!, "ルーム設定"],
  ] as const) {
    act(() => {
      button.focus();
      button.click();
    });
    await flush();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(title);
    closeDialog();
    clock.advance(100);
    await flush();
    expect(document.activeElement).toBe(button);
  }

  act(() => notice!.click());
  await flush();
  expect(requestPermission).toHaveBeenCalledTimes(1);

  act(() => {
    leave!.click();
    leave!.click();
  });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(leave!.disabled).toBe(true);
  expect(requests.filter((request) => request.url.endsWith("/leave"))).toHaveLength(1);
});

test("PCの一般参加者は待機中の通知を使え、対局中の退室は取り消せる", async () => {
  const room = waitingRoom();
  const { info, socket } = mount(room, { playerId: nextHostId, role: "player" });
  expect(info.querySelector("h1")?.textContent).toBe(`${room.players[0]!.name}の部屋`);
  expect(buttonLabels(info)).toEqual([...primaryActions, "参加を通知する", "退室"]);

  broadcast(socket, playingRoom(), hostId);
  expect(buttonLabels(info)).toEqual([...primaryActions, "退室"]);
  press(info, "退室");
  await flush();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.textContent).toContain("ルームから退室しますか？");
  press(dialog, "キャンセル");
  await flush();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(requests.some((request) => request.url.endsWith("/leave"))).toBe(false);
  expect(buttonLabels(info)).toEqual([...primaryActions, "退室"]);
});

test("PCの結果を閉じて再戦待機に戻ると、通常ルームの通知・設定が使える", async () => {
  const playing = playingRoom();
  const { info, socket } = mount(playing);
  expect(buttonLabels(info)).toEqual([...primaryActions, "退室"]);
  const match = replayMatch();
  const room = waitingRoom();
  broadcast(
    socket,
    {
      ...room,
      publicUpdatedAtMs: now + 1,
      lastRound: {
        game: match.game,
        players: match.participants.map(({ name, color }, index) => ({
          id: playerIds[index]!,
          name,
          color,
        })),
        replay: match.replay,
      },
    },
    hostId,
  );
  clock.advance(1000);
  await flush();
  const result = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(result.textContent).toContain("対局結果");
  closeDialog();
  await flush();
  press(document.body, "スキップ");
  await flush();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(info.querySelector("h1")?.textContent).toBe(`${room.players[0]!.name}の部屋`);
  expect(buttonLabels(info)).toEqual([...primaryActions, ...waitActions, "退室"]);
  expect(actionButtons(info).every((button) => !button.disabled)).toBe(true);
});

const room = waitingRoom();
const matchmaking = { id: room.instanceId, preparedAtMs: now };
test.each([
  [room, `${room.players[0]!.name}の部屋`, "ロビーへ戻る", "/games/four-reversi"],
  [{ ...room, tournamentId: 1 }, "大会戦", "大会へ戻る", "/tournaments/1"],
  [
    { ...room, matchmaking: { ...matchmaking, rated: true as const } },
    "レート戦",
    "マッチングへ",
    "/games/four-reversi?matchmaking=1",
  ],
  [
    { ...room, matchmaking },
    `${room.players[0]!.name}の部屋`,
    "マッチングへ",
    "/games/four-reversi?matchmaking=1",
  ],
] as const)("PCの観戦では名前と種別ごとの戻り先を表示する（%#）", (room, name, back, href) => {
  const { info } = mount(room, null);
  expect(info.querySelector("h1")?.textContent).toBe(name);
  expect(buttonLabels(info)).toEqual(primaryActions);
  const notice = [...info.querySelectorAll("p")].find(
    (paragraph) => paragraph.textContent === "観戦中です",
  )!;
  const link = info.querySelector<HTMLAnchorElement>("a")!;
  expect(link.textContent).toBe(back);
  expect(link.getAttribute("href")).toBe(href);
  expect(notice.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  act(() => link.click());
  expect(requests.some((request) => request.url.endsWith("/leave"))).toBe(false);
});
