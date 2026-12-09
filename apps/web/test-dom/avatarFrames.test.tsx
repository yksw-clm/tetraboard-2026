import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import {
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  type AvatarFrameTarget,
} from "@tetraboard/protocol";
import { RoomAvatarFramesConnected } from "../src/shared/avatarFrames";
import { AppAvatar } from "../src/shared/ui/AppAvatar";
import { act, clock, flush, render, requests, rerender } from "./harness";

const player: AvatarFrameTarget = {
  source: "profile",
  profileId: "10000000-0000-4000-8000-000000000001",
};
const other: AvatarFrameTarget = {
  source: "profile",
  profileId: "10000000-0000-4000-8000-000000000002",
};
const gold = { avatarFrame: "gold" };
const selector = '[data-avatar-frame="gold"]';
const queries = () => requests.filter((request) => request.url === "/api/avatar-frames");

test("同じ人をまとめ、別人・欠落・不正値を区別して SSR には枠を出さない", async () => {
  const view = render(
    <>
      <AppAvatar src={null} frameTarget={player} />
      <AppAvatar src={null} frameTarget={other} />
      <AppAvatar src={null} frameTarget={player} />
    </>,
  );
  clock.advance(0);
  expect(queries()).toHaveLength(1);
  expect(JSON.parse(String(queries()[0]!.init.body))).toEqual([player, other]);
  queries()[0]!.respond([gold, { avatarFrame: "unknown" }]);
  await flush();
  expect(view.querySelectorAll(selector)).toHaveLength(2);
  expect(renderToString(<AppAvatar src={null} frameTarget={player} />)).not.toContain(
    "data-avatar-frame",
  );

  clock.advance(45_000);
  queries()[1]!.respond(undefined, 404);
  await flush();
  expect(view.querySelectorAll(selector)).toHaveLength(0);
  expect(view.querySelectorAll("svg")).toHaveLength(3);
});

test("復元と切断で古い応答を破棄し、ルーム世代の照合後にだけ枠を戻す", async () => {
  const room = {
    source: "room",
    roomId: "12345",
    instanceId: "10000000-0000-4000-8000-000000000003",
    playerId: "10000000-0000-4000-8000-000000000004",
  } as const;
  const nextRoom = { ...room, instanceId: "10000000-0000-4000-8000-000000000005" };
  const board = (connected: boolean, target: AvatarFrameTarget) => (
    <RoomAvatarFramesConnected.Provider value={connected}>
      <AppAvatar src={null} frameTarget={target} />
    </RoomAvatarFramesConnected.Provider>
  );
  const view = render(board(true, room));
  clock.advance(0);
  queries()[0]!.respond([gold]);
  await flush();
  expect(view.querySelector(selector)).not.toBeNull();
  clock.advance(45_000);
  rerender(view, board(false, room));
  expect(view.querySelector(selector)).toBeNull();
  rerender(view, board(true, nextRoom));
  clock.advance(0);
  expect(JSON.parse(String(queries()[2]!.init.body))).toEqual([nextRoom]);
  queries()[1]!.respond([gold]);
  queries()[2]!.respond([{}]);
  await flush();
  expect(view.querySelector(selector)).toBeNull();

  act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  clock.advance(0);
  queries()[3]!.respond([gold]);
  await flush();
  expect(view.querySelector(selector)).not.toBeNull();
  clock.advance(45_000);
  clock.advance(10_000);
  expect(view.querySelector(selector)).toBeNull();
  expect(queries()[4]!.init.signal?.aborted).toBe(true);
  queries()[4]!.respond([gold]);
  await flush();
  expect(view.querySelector(selector)).toBeNull();
});

test("タブ復帰では確認時刻を迎えた枠だけをまとめて照会し、失敗した枠は期限まで保つ", async () => {
  const avatars = (showOther = false) => (
    <>
      <AppAvatar src={null} frameTarget={player} />
      {showOther && <AppAvatar src={null} frameTarget={other} />}
    </>
  );
  const view = render(avatars());
  clock.advance(0);
  queries()[0]!.respond([gold]);
  await flush();
  clock.advance(10_000);
  rerender(view, avatars(true));
  clock.advance(0);
  queries()[1]!.respond([gold]);
  await flush();

  const visibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
  const setVisibility = (value: DocumentVisibilityState) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value });
    act(() => document.dispatchEvent(new Event("visibilitychange")));
  };
  try {
    setVisibility("hidden");
    clock.advance(avatarFrameRefreshMs - 9_000);
    expect(queries()).toHaveLength(2);
    setVisibility("visible");
    act(() => window.dispatchEvent(new Event("focus")));
    expect(queries()).toHaveLength(3);
    expect(targetsFor(queries()[2]!)).toEqual([player]);
    expect(view.querySelectorAll(selector)).toHaveLength(2);
    queries()[2]!.respond({}, 503);
    await flush();
    expect(view.querySelectorAll(selector)).toHaveLength(2);

    clock.advance(9000);
    expect(targetsFor(queries()[3]!)).toEqual([other]);
    queries()[3]!.respond([{}]);
    await flush();
    expect(view.querySelectorAll(selector)).toHaveLength(1);
    clock.advance(avatarFrameMaxAgeMs - 55_000);
    expect(view.querySelectorAll(selector)).toHaveLength(0);
  } finally {
    if (visibility) Object.defineProperty(document, "visibilityState", visibility);
    else Reflect.deleteProperty(document, "visibilityState");
  }
});

const roomSeat = {
  source: "room",
  roomId: "12345",
  instanceId: "10000000-0000-4000-8000-000000000003",
  playerId: "10000000-0000-4000-8000-000000000004",
} as const;

function roomChatTarget(index: number) {
  return {
    source: "room-chat",
    roomId: roomSeat.roomId,
    instanceId: roomSeat.instanceId,
    matchId: "10000000-0000-4000-8000-000000000005",
    phase: "playing",
    messageId: `20000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  } as const;
}

const targetsFor = (query: ReturnType<typeof queries>[number]) =>
  JSON.parse(String(query.init.body)) as AvatarFrameTarget[];

test("旧 Worker が室内チャットの照会を拒んでも、同じ画面の席とプロフィールの枠は表示する", async () => {
  const view = render(
    <>
      <div data-avatar="seat">
        <AppAvatar src={null} frameTarget={roomSeat} />
      </div>
      <div data-avatar="chat">
        <AppAvatar src={null} frameTarget={roomChatTarget(1)} />
      </div>
      <div data-avatar="profile">
        <AppAvatar src={null} frameTarget={player} />
      </div>
    </>,
  );
  clock.advance(0);
  for (const query of queries()) {
    const targets = targetsFor(query);
    if (targets.some((item) => item.source === "room-chat")) query.respond({}, 400);
    else query.respond(targets.map(() => gold));
  }
  await flush();
  expect(view.querySelector(`[data-avatar="seat"] ${selector}`)).not.toBeNull();
  expect(view.querySelector(`[data-avatar="profile"] ${selector}`)).not.toBeNull();
  expect(view.querySelector(`[data-avatar="chat"] ${selector}`)).toBeNull();
  expect(queries().map(targetsFor)).toEqual([[roomSeat, player], [roomChatTarget(1)]]);
});

test("続けて届く発言は一括で照会し、100件の履歴も要求上限でだけ分割する", async () => {
  const avatars = (indexes: number[]) =>
    indexes.map((index) => (
      <AppAvatar key={index} src={null} frameTarget={roomChatTarget(index)} />
    ));
  const indexes = [1];
  const view = render(avatars(indexes));
  clock.advance(0);
  queries()[0]!.respond([gold]);
  await flush();
  for (let index = 2; index <= 6; index++) {
    clock.advance(100);
    indexes.push(index);
    rerender(view, avatars(indexes));
    clock.advance(0);
  }
  expect(queries()).toHaveLength(1);
  clock.advance(500);
  expect(queries()).toHaveLength(2);
  expect(targetsFor(queries()[1]!)).toEqual(indexes.slice(1).map(roomChatTarget));
  queries()[1]!.respond(indexes.slice(1).map(() => gold));
  await flush();
  expect(view.querySelectorAll(selector)).toHaveLength(6);

  rerender(view, avatars(Array.from({ length: 100 }, (_, index) => index + 10)));
  clock.advance(1000);
  const history = queries().slice(2).map(targetsFor);
  expect(history.map((targets) => targets.length)).toEqual([96, 4]);
  expect(history.flat()).toEqual(
    Array.from({ length: 100 }, (_, index) => roomChatTarget(index + 10)),
  );
});
