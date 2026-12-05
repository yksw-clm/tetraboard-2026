import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import type { AvatarFrameTarget } from "@tetraboard/protocol";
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
