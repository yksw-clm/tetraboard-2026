import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { useFourShogiRoomSession } from "../src/features/room/useFourShogiRoomSession";
import * as clientErrors from "../src/shared/clientErrors";
import { saveRoomMembershipToken } from "../src/shared/roomMembership";
import { playingShogiRoom, waitingShogiRoom } from "../test/fixtures/fourShogiFixtures";
import { membership, now, playerIds, token } from "../test/fixtures/rooms";
import { act, clock, renderHook, wrap } from "./harness";
import { installSocket, Socket } from "./socket";

const report = mock((_kind: string, _message: string) => {});
let restore: () => void;
beforeEach(() => {
  report.mockClear();
  const reporting = spyOn(clientErrors, "reportClientError").mockImplementation(report);
  const restoreSocket = installSocket();
  restore = () => {
    reporting.mockRestore();
    restoreSocket();
  };
});
afterEach(() => restore());

function mount() {
  const room = waitingShogiRoom();
  saveRoomMembershipToken(room.id, token);
  const hook = renderHook(
    useFourShogiRoomSession,
    {
      initialRoom: room,
      initialMembership: membership,
      initialServerNowMs: now,
      initialPresence: { hostPlayerId: playerIds[0]!, connectedPlayerIds: playerIds },
    },
    wrap(),
  );
  const socket = Socket.instances.at(-1)!;
  act(() => {
    socket.open();
    socket.snapshot(playingShogiRoom(), now + clock.now);
    socket.receive({ type: "room.authenticated", membership });
  });
  return { hook, socket };
}

function stall() {
  clock.advance(5000, { delayed: true });
}

test("非表示から戻った区間、freeze、pagehide は停止として送らない", () => {
  mount();
  const descriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
  try {
    for (const value of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, value });
      act(() => document.dispatchEvent(new Event("visibilitychange")));
    }
    stall();
    document.dispatchEvent(new Event("freeze"));
    stall();
    act(() => window.dispatchEvent(new Event("pagehide")));
    stall();
    clock.advance(1000);
    expect(report).not.toHaveBeenCalled();
  } finally {
    if (descriptor) Object.defineProperty(document, "visibilityState", descriptor);
    else Reflect.deleteProperty(document, "visibilityState");
  }
});

test("送信待ちの間に離れたルームの停止も離脱後の停止も送らない", () => {
  const { hook } = mount();
  stall();
  hook.unmount();
  clock.advance(1000);
  stall();
  clock.advance(1000);
  expect(report).not.toHaveBeenCalled();
});

test("停止開始時の情報を1秒後に1回送り、再入室しても合計3件まで", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "PerformanceObserver");
  const observe = mock((_options: PerformanceObserverInit) => {});
  const disconnect = mock(() => {});
  let deliver!: () => void;
  class Observer {
    static supportedEntryTypes = ["longtask", "long-animation-frame"];
    observe = observe;
    disconnect = disconnect;
    constructor(callback: (list: { getEntries(): unknown[] }) => void) {
      deliver = () => callback({ getEntries: () => [{ startTime: 3100, duration: 4800 }] });
    }
  }
  Object.defineProperty(globalThis, "PerformanceObserver", { configurable: true, value: Observer });
  const previousRestore = restore;
  restore = () => {
    if (original) Object.defineProperty(globalThis, "PerformanceObserver", original);
    else Reflect.deleteProperty(globalThis, "PerformanceObserver");
    previousRestore();
  };
  const { hook, socket } = mount();
  expect(observe).toHaveBeenCalledWith({ type: "long-animation-frame", buffered: true });
  clock.advance(3000);
  act(() => socket.snapshot(waitingShogiRoom(), now + clock.now));
  stall();
  clock.advance(999);
  deliver();
  expect(report).not.toHaveBeenCalled();
  clock.advance(1);
  expect(report.mock.calls).toEqual([
    ["RoomStall", "game=four-shogi gap=5s status=playing ownTurn=1 lastMsg=3s frames=1/4800ms"],
  ]);
  hook.unmount();
  expect(disconnect).toHaveBeenCalledTimes(1);
  Observer.supportedEntryTypes = ["longtask"];
  mount();
  expect(observe).toHaveBeenCalledWith({ type: "longtask", buffered: true });
  for (let i = 0; i < 3; i++) {
    stall();
    clock.advance(1000);
  }
  expect(report).toHaveBeenCalledTimes(3);
});
