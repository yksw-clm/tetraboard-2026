import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { useRef } from "react";
import type { FourReversiRoom, RoomMembership } from "@tetraboard/protocol";
import { RoomInfo } from "../src/features/room/RoomInfo";
import { useRoomSession } from "../src/features/room/useRoomSession";
import { updatePageMetadata } from "../src/seo/pageMetadata";
import { saveRoomMembershipToken } from "../src/shared/roomMembership";
import { membership, now, playingRoom, token, waitingRoom } from "../test/fixtures/rooms";
import { act, clock, flush, press, render, requests, rerender, wrap } from "./harness";
import { installSocket, Socket } from "./socket";

const presence = { hostPlayerId: membership.playerId, connectedPlayerIds: [membership.playerId] };
const shown: BrowserNotification[] = [];
const requestPermission = mock(async (): Promise<NotificationPermission> => {
  BrowserNotification.permission = "granted";
  return "granted";
});
class BrowserNotification {
  static permission: NotificationPermission;
  static requestPermission = requestPermission;
  onclick: (() => void) | null = null;
  close = mock(() => {});
  readonly options: NotificationOptions;

  constructor(_title: string, options: NotificationOptions) {
    this.options = options;
    shown.push(this);
  }
}

let restoreSocket: () => void;
const notificationDescriptor = Object.getOwnPropertyDescriptor(window, "Notification");
const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
function setNotification(api: typeof BrowserNotification | undefined) {
  Object.defineProperty(window, "Notification", { configurable: true, value: api });
}
function setVisibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { configurable: true, value });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}
beforeEach(() => {
  restoreSocket = installSocket();
  shown.length = 0;
  BrowserNotification.permission = "default";
  requestPermission.mockClear();
  setNotification(BrowserNotification);
  setVisibility("visible");
});
afterEach(() => {
  restoreSocket();
  if (notificationDescriptor) Object.defineProperty(window, "Notification", notificationDescriptor);
  else Reflect.deleteProperty(window, "Notification");
  if (visibilityDescriptor)
    Object.defineProperty(document, "visibilityState", visibilityDescriptor);
  else Reflect.deleteProperty(document, "visibilityState");
});

function mount(room: FourReversiRoom, member: RoomMembership | null = membership) {
  updatePageMetadata(`/rooms/${room.id}`, room);
  const originalTitle = document.title;
  if (member) saveRoomMembershipToken(room.id, token);
  function WaitingRoomInfo() {
    const session = useRoomSession({
      initialRoom: room,
      initialMembership: member,
      initialPresence: presence,
      initialServerNowMs: now,
    });
    const buttonRef = useRef<HTMLButtonElement>(null);
    return (
      <RoomInfo
        desktop
        session={session}
        onLeave={() => {}}
        onShare={() => {}}
        onRoomSettings={() => {}}
        onFeedback={() => {}}
        feedbackButtonRef={buttonRef}
      />
    );
  }
  return { view: render(wrap()(<WaitingRoomInfo />)), originalTitle };
}

function connect(room: FourReversiRoom, member: RoomMembership | null = membership, at = now) {
  const socket = Socket.instances.at(-1)!;
  socket.open();
  socket.snapshot(room, at);
  if (member) socket.receive({ type: "room.authenticated", membership: member });
  return socket;
}

function withSeats(count: number) {
  const room = waitingRoom();
  return { ...room, players: room.players.slice(0, count) };
}

function joinNoticeButton(view: HTMLElement) {
  return [...view.querySelectorAll("button")].find((button) =>
    /^(参加を通知|通知はブラウザ|このブラウザでは通知)/.test(button.textContent ?? ""),
  );
}

test("ボタンで許可した後、非表示中の新規参加を人数と表示名で知らせる", async () => {
  const room = withSeats(1);
  const { view, originalTitle } = mount(room);
  const socket = connect(room);
  expect(requestPermission).not.toHaveBeenCalled();
  press(view, "参加を通知する");
  await flush();
  expect(requestPermission).toHaveBeenCalledTimes(1);
  expect(joinNoticeButton(view)?.textContent).toBe("参加を通知中");
  expect(joinNoticeButton(view)?.disabled).toBe(true);

  socket.snapshot(withSeats(2), now + 1);
  expect(document.title).toBe(originalTitle);
  expect(shown).toHaveLength(0);
  setVisibility("hidden");
  const third = withSeats(3);
  socket.snapshot(third, now + 2);
  expect(document.title).toBe("(1) 参加者が来ました");
  socket.snapshot(third, now + 3);
  expect(document.title).toBe("(1) 参加者が来ました");
  socket.snapshot(withSeats(4), now + 4);
  expect(document.title).toBe("(2) 参加者が来ました");
  expect(shown.map((notice) => notice.options.body)).toEqual([
    "参加者3さんが参加しました",
    "参加者4さんが参加しました",
  ]);

  const focus = spyOn(window, "focus").mockImplementation(() => {});
  try {
    shown[0]!.onclick?.();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(shown[0]!.close).toHaveBeenCalledTimes(1);
  } finally {
    focus.mockRestore();
  }
  setVisibility("visible");
  expect(document.title).toBe(originalTitle);
});

test.each(["denied", "unavailable"] as const)(
  "通知が %s の場合は利用できない旨を表示し、タブ名で知らせる",
  async (permission) => {
    if (permission === "unavailable") setNotification(undefined);
    const room = withSeats(1);
    const { view } = mount(room, { ...membership, role: "player" });
    const socket = connect(room, { ...membership, role: "player" });
    if (permission === "denied") {
      requestPermission.mockImplementationOnce(
        async () => (BrowserNotification.permission = "denied"),
      );
      press(view, "参加を通知する");
      await flush();
    }
    expect(joinNoticeButton(view)?.textContent).toBe(
      permission === "denied"
        ? "通知はブラウザで許可されていません"
        : "このブラウザでは通知を使えません",
    );
    expect(joinNoticeButton(view)?.disabled).toBe(true);
    setVisibility("hidden");
    socket.snapshot(withSeats(2));
    expect(document.title).toBe("(1) 参加者が来ました");
    expect(shown).toHaveLength(0);
  },
);

test.each(["spectator", "playing", "tournament", "matchmaking"] as const)(
  "%s では通知ボタンと参加の通知を出さない",
  (scope) => {
    BrowserNotification.permission = "granted";
    const member = scope === "spectator" ? null : membership;
    const room = {
      ...withSeats(1),
      ...(scope === "tournament" ? { tournamentId: 1 } : {}),
      ...(scope === "matchmaking"
        ? { matchmaking: { id: crypto.randomUUID(), preparedAtMs: now } }
        : {}),
    };
    const { view, originalTitle } = mount(room, member);
    const socket = connect(room, member);
    setVisibility("hidden");
    const next = scope === "playing" ? playingRoom() : { ...room, players: withSeats(2).players };
    socket.snapshot(next);
    expect(joinNoticeButton(view)).toBeUndefined();
    expect(document.title).toBe(originalTitle);
    expect(shown).toHaveLength(0);
  },
);

test("初回のスナップショットにいる人と自分の席、CPU追加では知らせない", () => {
  BrowserNotification.permission = "granted";
  const { originalTitle } = mount(withSeats(1));
  setVisibility("hidden");
  const room = withSeats(2);
  const socket = connect({ ...room, players: room.players.slice(1) });
  socket.snapshot(room);
  const cpu = {
    id: withSeats(3).players[2]!.id,
    name: "CPU",
    kind: "cpu",
    level: 1,
    ready: true,
    reconnectDeadline: null,
    color: null,
  } as const;
  socket.snapshot({
    ...room,
    players: [...room.players, cpu],
  });
  expect(document.title).toBe(originalTitle);
  expect(shown).toHaveLength(0);
});

test("非表示中の再接続では取得済みの参加を知らせず、再接続後の新規参加を拾う", async () => {
  BrowserNotification.permission = "granted";
  const room = withSeats(1);
  const { originalTitle } = mount(room);
  const socket = connect(room);
  setVisibility("hidden");
  act(() => socket.close());
  clock.advance(1000);
  requests[0]!.respond({ room: withSeats(2), presence, serverNowMs: now + 998 });
  await flush();
  requests[1]!.respond(membership);
  await flush();
  const resumed = connect(withSeats(3), membership, now + 999);
  expect(document.title).toBe(originalTitle);
  expect(shown).toHaveLength(0);

  resumed.snapshot(withSeats(4), now + 1000);
  expect(document.title).toBe("(1) 参加者が来ました");
  expect(shown.map((notice) => notice.options.body)).toEqual(["参加者4さんが参加しました"]);
});

async function reconnectBeforeAuth(room: FourReversiRoom, at: number) {
  clock.advance(1000);
  requests.at(-1)!.respond({ room, presence, serverNowMs: at - 1 });
  await flush();
  requests.at(-1)!.respond(membership);
  await flush();
  return connect(room, null, at);
}

test("再接続の認証前に届いた参加は、認証が成功した時点で知らせる", async () => {
  BrowserNotification.permission = "granted";
  const room = withSeats(2);
  const { originalTitle } = mount(room);
  const socket = connect(room);
  setVisibility("hidden");
  act(() => socket.close());
  const resumed = await reconnectBeforeAuth(room, now + 1000);

  resumed.snapshot(withSeats(3), now + 1001);
  expect(document.title).toBe(originalTitle);
  expect(shown).toHaveLength(0);

  resumed.receive({ type: "room.authenticated", membership });
  expect(document.title).toBe("(1) 参加者が来ました");
  expect(shown.map((notice) => notice.options.body)).toEqual(["参加者3さんが参加しました"]);
});

test.each(["unauthorized", "close"] as const)(
  "再接続の認証前に %s が起きると、保留した参加を以後も知らせない",
  async (failure) => {
    BrowserNotification.permission = "granted";
    const room = withSeats(2);
    const { originalTitle } = mount(room);
    const socket = connect(room);
    setVisibility("hidden");
    act(() => socket.close());
    const resumed = await reconnectBeforeAuth(room, now + 1000);

    const joined = withSeats(3);
    resumed.snapshot(joined, now + 1001);
    let next = resumed;
    if (failure === "unauthorized") {
      resumed.receive({ type: "room.error", error: "unauthorized" });
      requests.at(-1)!.respond({ room: joined, presence, serverNowMs: now + 1002 });
      await flush();
      requests.at(-1)!.respond(membership);
      await flush();
    } else {
      act(() => resumed.close());
      resumed.receive({ type: "room.authenticated", membership });
      next = await reconnectBeforeAuth(joined, now + 2000);
    }
    expect(document.title).toBe(originalTitle);
    expect(shown).toHaveLength(0);

    next.receive({ type: "room.authenticated", membership });
    expect(document.title).toBe(originalTitle);
    expect(shown).toHaveLength(0);
  },
);

test.each(["対局開始", "参加者の退室"] as const)(
  "認証までに %s が起きたときは、最新のルームで通知対象を判定する",
  async (change) => {
    BrowserNotification.permission = "granted";
    const room = withSeats(2);
    const { originalTitle } = mount(room);
    const socket = connect(room);
    setVisibility("hidden");
    act(() => socket.close());
    const resumed = await reconnectBeforeAuth(room, now + 1000);

    resumed.snapshot(withSeats(3), now + 1001);
    resumed.snapshot(change === "対局開始" ? playingRoom() : room, now + 1002);
    resumed.receive({ type: "room.authenticated", membership });

    expect(document.title).toBe(originalTitle);
    expect(shown).toHaveLength(0);
  },
);

test("表示復帰の取得で見えた席を再通知せず、非表示に戻ると人数を数え直す", async () => {
  const room = withSeats(1);
  const { originalTitle } = mount(room);
  const socket = connect(room);
  setVisibility("hidden");
  socket.snapshot(withSeats(2), now + 1);
  expect(document.title).toBe("(1) 参加者が来ました");
  setVisibility("visible");
  expect(document.title).toBe(originalTitle);
  requests[0]!.respond({ room: withSeats(3), presence, serverNowMs: now + 2 });
  await flush();
  requests[1]!.respond(membership);
  await flush();
  socket.receive({ type: "room.authenticated", membership });

  setVisibility("hidden");
  socket.snapshot(withSeats(2), now + 2);
  socket.snapshot(withSeats(3), now + 3);
  expect(document.title).toBe(originalTitle);
  socket.snapshot(withSeats(4), now + 4);
  expect(document.title).toBe("(1) 参加者が来ました");
});

test("同じルームのメタ情報が再設定されても人数を表示し、ルームを離れると元に戻る", () => {
  const room = withSeats(1);
  const { view, originalTitle } = mount(room);
  const socket = connect(room);
  setVisibility("hidden");
  socket.snapshot(withSeats(2));
  updatePageMetadata(`/rooms/${room.id}`, room);
  expect(document.title).toBe("(1) 参加者が来ました");
  expect(document.head.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe(
    originalTitle,
  );
  rerender(view, null);
  expect(document.title).toBe(originalTitle);
});

test("他のページへ移ったときはルームの後処理で遷移先のタブ名を上書きしない", () => {
  const room = withSeats(1);
  const { view } = mount(room);
  const socket = connect(room);
  setVisibility("hidden");
  socket.snapshot(withSeats(2));
  updatePageMetadata("/", undefined, undefined, undefined, {
    title: "遷移先のタイトル",
    description: "遷移先の説明",
  });
  rerender(view, null);
  expect(document.title).toBe("遷移先のタイトル");
});
