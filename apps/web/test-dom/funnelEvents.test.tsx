import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { roomForEntryResponse, roomTimeControl } from "@tetraboard/protocol";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AccountContext } from "../src/features/account/useAccount";
import { RoomEntryDialog } from "../src/features/lobby/RoomEntryDialog";
import { useRoomEntry } from "../src/features/lobby/useRoomEntry";
import {
  resetFunnelEventsForTest,
  sendFunnelEvent,
  startPageViews,
} from "../src/shared/funnelEvents";
import { membership, now, token, waitingRoom } from "../test/fixtures/rooms";
import { completeGuestAccount } from "./guestAccountFixtures";
import { flush, press, render, rerender, wrap } from "./harness";
import { profile } from "../test/fixtures/account";

const original = Object.getOwnPropertyDescriptor(navigator, "sendBeacon");
let beacon: ReturnType<typeof mock<(url: string, body: Blob) => boolean>>;
beforeEach(() => {
  resetFunnelEventsForTest();
  beacon = mock((_url: string, _body: Blob) => true);
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: beacon });
});
afterEach(() => {
  if (original) Object.defineProperty(navigator, "sendBeacon", original);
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

test("画面内でパスが変わったときだけ、画面の種類とゲームを送る", async () => {
  const router = createMemoryRouter(
    [
      { path: "/", element: null },
      { path: "/games/:game", element: null },
      { id: "room", path: "/rooms/:id", loader: () => ({ game: "shogi" }), element: null },
      { path: "/privacy", element: null },
    ],
    { initialEntries: ["/"] },
  );
  const stop = startPageViews(router);
  await router.navigate("/games/reversi");
  await router.navigate("/games/reversi?matchmaking=1");
  await router.navigate("/rooms/12345");
  await router.navigate("/privacy");
  await router.navigate("/");
  stop();
  await router.navigate("/games/gomoku");
  expect(await sent()).toEqual([
    { name: "page_viewed", page: "lobby", game: "reversi" },
    { name: "page_viewed", page: "room", game: "shogi" },
    { name: "page_viewed", page: "general-lobby", game: null },
  ]);
});

test("大会への導線は既存の計測と1分20件の送信上限を共有する", async () => {
  const view = {
    name: "tournament_cta_viewed",
    game: "four-shogi",
    tournamentId: 42,
    placement: "general_lobby",
    status: "upcoming",
    entryStatus: "unknown",
  } as const;
  const entry = { name: "entry_opened", intent: "quick", game: "reversi" } as const;
  for (let i = 0; i < 19; i++) sendFunnelEvent(entry);
  sendFunnelEvent(view);
  sendFunnelEvent(view);
  sendFunnelEvent(entry);
  expect(await sent()).toEqual([...Array.from({ length: 19 }, () => entry), view]);
});

test("入室ダイアログは表示ごとに1回だけ開いたことを送る", async () => {
  const props = {
    name: "",
    roomCode: "",
    mode: "singles" as const,
    cpuLevel: 1 as const,
    onCpuLevelChange: () => {},
    timeControl: roomTimeControl,
    onTimeControlChange: () => {},
    busy: false,
    message: null,
    onNameChange: () => {},
    onRoomCodeChange: () => {},
    onModeChange: () => {},
    onSubmit: () => {},
    onClose: () => {},
  };
  const view = render(wrap(profile)(<RoomEntryDialog game="gomoku" intent="create" {...props} />));
  await flush();
  rerender(view, wrap(profile)(<RoomEntryDialog game="gomoku" intent="create" {...props} busy />));
  await flush();
  expect(await sent()).toEqual([{ name: "entry_opened", intent: "create", game: "gomoku" }]);
});

function mountEntry(intent: "create" | "join", roomCode?: string) {
  function Lobby() {
    const entry = useRoomEntry("four-reversi");
    return (
      <button
        onClick={() => void entry.submitRoom(intent, roomCode ?? waitingRoom().id, undefined)}
      >
        進む
      </button>
    );
  }
  const router = createMemoryRouter([
    { path: "/", element: <Lobby /> },
    { path: "/rooms/:id", element: <output>room</output> },
  ]);
  localStorage.setItem("tetraboard:guest-name", "参加者");
  return render(
    <AccountContext.Provider
      value={{ user: null, loading: false, error: null, refresh: async () => {}, update: () => {} }}
    >
      <RouterProvider router={router} />
    </AccountContext.Provider>,
  );
}

test("ルーム番号の誤りは、送信と失敗の理由だけを送る", async () => {
  const view = mountEntry("join", "12");
  press(view, "進む");
  await flush();
  expect(await sent()).toEqual([
    { name: "entry_submitted", intent: "join", game: "four-reversi" },
    { name: "entry_failed", intent: "join", game: "four-reversi", reason: "invalid_room_code" },
  ]);
});

test("ルームを作れたら、作成とルームの世代、CPUの数を送る", async () => {
  const room = waitingRoom();
  const view = mountEntry("create");
  press(view, "進む");
  const creation = await completeGuestAccount("参加者", 0);
  creation.respond(
    {
      room: roomForEntryResponse(room),
      membership: { ...membership, token },
      snapshot: {
        room,
        presence: { hostPlayerId: membership.playerId, connectedPlayerIds: [] },
        serverNowMs: now,
        stampsSupported: true,
      },
      currentMembership: { ...membership, accountLinked: true },
    },
    201,
  );
  await flush();
  expect(await sent()).toEqual([
    { name: "entry_submitted", intent: "create", game: "four-reversi" },
    {
      name: "room_created",
      intent: "create",
      game: "four-reversi",
      roomInstanceId: room.instanceId,
      cpus: room.players.filter((player) => player.kind === "cpu").length,
    },
  ]);
});

test("サーバーが断った作成は、ルームAPIのエラー種別を理由に送る", async () => {
  const view = mountEntry("create");
  press(view, "進む");
  const creation = await completeGuestAccount("参加者", 0);
  creation.respond({ error: "rate_limited" }, 429);
  await flush();
  expect((await sent()).at(-1)).toEqual({
    name: "entry_failed",
    intent: "create",
    game: "four-reversi",
    reason: "rate_limited",
  });
});
