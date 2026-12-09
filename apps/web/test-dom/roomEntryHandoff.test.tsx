import { expect, test } from "bun:test";
import { roomForEntryResponse, type AccountProfile } from "@tetraboard/protocol";
import { gameCatalog } from "@tetraboard/protocol/games";
import { legalVersion } from "@tetraboard/protocol/legal-consent";
import type { ReactElement } from "react";
import { createMemoryRouter, Link, RouterProvider, useLoaderData } from "react-router";
import { useRoomEntry } from "../src/features/lobby/useRoomEntry";
import FourReversiRoomDetail from "../src/features/room/FourReversiRoomDetail";
import { RoomNameField } from "../src/features/room/RoomNameField";
import { roomLoader, type RoomLoaderData } from "../src/features/room/roomLoader";
import { useRoomInvitation } from "../src/features/room/useRoomInvitation";
import { AccountLayout } from "../src/features/account/AccountSession";
import { AccountContext, useAccount } from "../src/features/account/useAccount";
import { advanceAccountRequestGeneration } from "../src/features/account/accountRequestScope";
import { saveMatchmakingRoom } from "../src/features/matchmaking/matchmakingStorage";
import { saveTournamentRoom } from "../src/features/tournaments/tournamentQueueStorage";
import { readRoomMembershipToken, saveRoomMembershipToken } from "../src/shared/roomMembership";
import { createFriendRoomIntent } from "../src/shared/friendRoomIntent";
import { profile } from "../test/fixtures/account";
import { membership, now, token, waitingRoom } from "../test/fixtures/rooms";
import { completeGuestAccount, guestProfile } from "./guestAccountFixtures";
import {
  focusAfterSessionInterval,
  receiveSessionNotice,
  act,
  clock,
  enter,
  flush,
  press,
  render,
  requests,
} from "./harness";
import { installSocket, Socket } from "./socket";

const room = waitingRoom();
const snapshot = {
  room,
  presence: { hostPlayerId: membership.playerId, connectedPlayerIds: [] },
  serverNowMs: now,
  stampsSupported: true,
};
const currentMembership = { ...membership, accountLinked: true };
const entry = {
  room: roomForEntryResponse(room),
  membership: { ...membership, token },
  snapshot,
  currentMembership,
};

function mountEntry(
  user: AccountProfile | null,
  intent: "create" | "join",
  loader = roomLoader,
  { roomElement, withRoomName }: { roomElement?: ReactElement; withRoomName?: boolean } = {},
) {
  function Lobby() {
    const entry = useRoomEntry();
    return (
      <>
        {withRoomName && <RoomNameField {...entry.roomNameDraft} disabled={false} />}
        <button
          onClick={() =>
            void entry.submitRoom(
              intent,
              room.id,
              room.instanceId,
              undefined,
              withRoomName ? entry.roomNameDraft.value : undefined,
            )
          }
        >
          進む
        </button>
      </>
    );
  }
  function Room() {
    const data = useLoaderData<RoomLoaderData>();
    return <output>{data.membership?.playerId}</output>;
  }
  const router = createMemoryRouter([
    { path: "/", element: <Lobby /> },
    { id: "room", path: "/rooms/:id", loader, element: roomElement ?? <Room /> },
  ]);
  localStorage.setItem("tetraboard:guest-name", "参加者");
  const view = render(
    <AccountContext.Provider
      value={{ user, loading: false, error: null, refresh: async () => {}, update: () => {} }}
    >
      <RouterProvider router={router} />
    </AccountContext.Provider>,
  );
  return { router, view };
}

function httpRequests() {
  return requests.map(({ url, init }) => [init.method ?? "GET", url]);
}

test("初回ゲストは Cookie の読み戻しを含む HTTP 4 回でルームへ進む", async () => {
  const chunk = Promise.withResolvers<void>();
  const { router, view } = mountEntry(null, "create", async (args) => {
    await chunk.promise;
    return roomLoader(args);
  });
  press(view, "進む");
  const creation = await completeGuestAccount("参加者", 0);
  expect(httpRequests()).toEqual([
    ["GET", "/api/account/session"],
    ["POST", "/api/account/guest"],
    ["GET", "/api/account/session"],
    ["POST", "/api/rooms?snapshot=1"],
  ]);
  creation.respond(entry, 201);
  await flush();
  clock.advance(250);
  chunk.resolve();
  await flush();
  expect(router.state.location.pathname).toBe(`/rooms/${room.id}`);
  expect(view.querySelector("output")?.textContent).toBe(membership.playerId);
  expect(router.state.loaderData.room).toEqual({
    ...snapshot,
    game: "four-reversi",
    invited: false,
    membership: currentMembership,
    serverNowMs: now + 250,
  });
  expect(requests).toHaveLength(4);
});

test.each([
  { label: "設定済みゲスト", user: guestProfile(), intent: "create" },
  { label: "登録者", user: profile, intent: "create" },
] as const)(
  "$label の $intent はセッション確認と作成の HTTP 2 回で進む",
  async ({ user, intent }) => {
    const { router, view } = mountEntry(user, intent);
    press(view, "進む");
    requests[0]!.respond({ user });
    await flush();
    expect(httpRequests()).toEqual([
      ["GET", "/api/account/session"],
      ["POST", "/api/rooms?snapshot=1"],
    ]);
    expect(JSON.parse(String(requests[1]!.init.body))).toMatchObject({
      quickPlay: false,
    });
    expect(JSON.parse(String(requests[1]!.init.body))).not.toHaveProperty("name");
    requests[1]!.respond(entry, 201);
    await flush();
    expect(router.state.location.pathname).toBe(`/rooms/${room.id}`);
    expect(view.querySelector("output")?.textContent).toBe(membership.playerId);
    expect(requests).toHaveLength(2);
  },
);

test.each([true, false])(
  "ロック内で登録者が見つかったときに初回設定済みか確認する（%s）",
  async (profileCompleted) => {
    const lock = Promise.withResolvers<void>();
    const original = Object.getOwnPropertyDescriptor(navigator, "locks");
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        async request(_name: string, callback: () => Promise<AccountProfile>) {
          await lock.promise;
          return callback();
        },
      },
    });
    try {
      const { router, view } = mountEntry(null, "create");
      press(view, "進む");
      expect(requests).toHaveLength(0);
      lock.resolve();
      await flush();
      requests[0]!.respond({ user: { ...profile, profileCompleted } });
      await flush();
      expect(httpRequests()).toEqual([
        ["GET", "/api/account/session"],
        ...(profileCompleted ? [["POST", "/api/rooms?snapshot=1"]] : []),
      ]);
      if (profileCompleted) {
        expect(JSON.parse(String(requests[1]!.init.body))).not.toHaveProperty("name");
        requests[1]!.respond(entry, 201);
        await flush();
      }
      expect(router.state.location.pathname).toBe(profileCompleted ? `/rooms/${room.id}` : "/");
    } finally {
      if (original) Object.defineProperty(navigator, "locks", original);
      else Reflect.deleteProperty(navigator, "locks");
    }
  },
);

test("招待参加は投稿前に世代を確認し、遷移後の GET は省く。次の loader は GET する", async () => {
  const playerId = room.players[1]!.id;
  const participant = { playerId, role: "player" as const, accountLinked: true };
  const { router, view } = mountEntry(profile, "join");
  press(view, "進む");
  requests[0]!.respond({ user: profile });
  await flush();
  requests[1]!.respond(snapshot);
  await flush();
  const expected = [
    ["GET", "/api/account/session"],
    ["GET", `/api/rooms/${room.id}?stamps=1&eliminatedHands=1`],
    ["POST", `/api/rooms/${room.id}/players?snapshot=1`],
  ];
  expect(httpRequests()).toEqual(expected);
  requests[2]!.respond({
    ...entry,
    membership: { playerId, role: "player", token },
    currentMembership: participant,
  });
  await flush();
  expect(router.state.location.pathname).toBe(`/rooms/${room.id}`);
  expect(view.querySelector("output")?.textContent).toBe(playerId);
  expect(httpRequests()).toEqual(expected);

  act(() => void router.revalidate());
  requests[3]!.respond(snapshot);
  await flush();
  requests[4]!.respond(participant);
  await flush();
  expect(httpRequests()).toEqual([
    ...expected,
    ["GET", `/api/rooms/${room.id}?stamps=1&eliminatedHands=1`],
    ["GET", `/api/rooms/${room.id}/me`],
  ]);
  expect(view.querySelector("output")?.textContent).toBe(playerId);
});

test.each(["招待先取得", "既存席取得", "参加送信"])(
  "%s の応答待ちに認証が変わると入室を反映しない",
  async (phase) => {
    if (phase === "既存席取得") saveRoomMembershipToken(room.id, token);
    const { router, view } = mountEntry(profile, "join");
    press(view, "進む");
    requests[0]!.respond({ user: profile });
    await flush();
    if (phase === "招待先取得") {
      advanceAccountRequestGeneration();
      requests[1]!.respond(snapshot);
    } else {
      requests[1]!.respond(snapshot);
      await flush();
      advanceAccountRequestGeneration();
      if (phase === "既存席取得") {
        expect(requests[2]!.url).toBe(`/api/rooms/${room.id}/me`);
        requests[2]!.respond({ error: "unauthorized" }, 401);
      } else {
        expect(requests[2]!.url).toBe(`/api/rooms/${room.id}/players?snapshot=1`);
        requests[2]!.respond(
          { ...entry, membership: { playerId: room.players[1]!.id, role: "player", token } },
          200,
        );
      }
    }
    await flush();
    expect(requests).toHaveLength(phase === "招待先取得" ? 2 : 3);
    expect(router.state.location.pathname).toBe("/");
    expect(readRoomMembershipToken(room.id)).toBe(phase === "既存席取得" ? token : null);
  },
);

test.each(["create", "join"] as const)(
  "%s の直後、旧形式の応答で資格を保存し、初回の WebSocket でルーム情報に名前を表示する",
  async (intent) => {
    const restoreSocket = installSocket();
    const roomName = "対戦しませんか";
    const namedRoom = { ...room, roomName };
    const issued =
      intent === "create" ? membership : { playerId: room.players[1]!.id, role: "player" as const };
    function LiveRoom() {
      const data = useLoaderData<RoomLoaderData>();
      if (data.game !== "four-reversi") throw new Error("Expected four-reversi");
      return (
        <FourReversiRoomDetail
          initialRoom={data.room}
          initialMembership={data.membership}
          initialServerNowMs={data.serverNowMs}
          initialPresence={data.presence}
          invited={data.invited}
        />
      );
    }
    try {
      const { router, view } = mountEntry(profile, intent, roomLoader, {
        roomElement: <LiveRoom />,
        withRoomName: intent === "create",
      });
      if (intent === "create") enter(view.querySelector("input")!, roomName);
      press(view, "進む");
      requests[0]!.respond({ user: profile });
      await flush();
      if (intent === "join") {
        requests[1]!.respond({ ...snapshot, room: namedRoom });
        await flush();
      }
      const post = requests.at(-1)!;
      expect(post.init.method).toBe("POST");
      if (intent === "create") expect(JSON.parse(String(post.init.body)).roomName).toBe(roomName);
      post.respond(
        { ...entry, membership: { ...issued, token }, currentMembership: issued },
        intent === "create" ? 201 : 200,
      );
      await flush();
      expect(router.state.location.pathname).toBe(`/rooms/${room.id}`);
      expect(readRoomMembershipToken(room.id)).toBe(token);
      const info = [...view.querySelectorAll("h1")].find((h1) => h1.textContent === "ルーム情報")
        ?.parentElement?.parentElement;
      expect(info?.textContent).not.toContain(roomName);
      const socket = Socket.instances.at(-1)!;
      socket.open();
      socket.snapshot(namedRoom);
      socket.receive({ type: "room.authenticated", membership: issued });
      await flush();
      expect(info?.textContent).toContain(roomName);
    } finally {
      restoreSocket();
    }
  },
);

test.each([
  { intent: "create", status: 201, invalid: { snapshot: { ...snapshot, serverNowMs: "invalid" } } },
  { intent: "join", status: 200, invalid: { snapshot: { ...snapshot, serverNowMs: "invalid" } } },
  {
    intent: "create",
    status: 201,
    invalid: { currentMembership: { ...currentMembership, accountLinked: "invalid" } },
  },
] as const)(
  "$status 応答の初期表示データが不正でも資格を保存し、遷移時に GET を2回送る",
  async ({ intent, status, invalid }) => {
    const { router, view } = mountEntry(profile, intent);
    press(view, "進む");
    requests[0]!.respond({ user: profile });
    await flush();
    const roomUrl = `/api/rooms/${room.id}?stamps=1&eliminatedHands=1`;
    const expected = [["GET", "/api/account/session"]];
    const issuedFor =
      intent === "create"
        ? currentMembership
        : { playerId: room.players[1]!.id, role: "player" as const, accountLinked: true };
    if (intent === "join") {
      expect(requests[1]?.url).toBe(roomUrl);
      requests[1]!.respond(snapshot);
      await flush();
      expected.push(["GET", roomUrl], ["POST", `/api/rooms/${room.id}/players?snapshot=1`]);
    } else {
      expected.push(["POST", "/api/rooms?snapshot=1"]);
    }
    expect(httpRequests()).toEqual(expected);
    requests.at(-1)!.respond(
      {
        ...entry,
        membership: { playerId: issuedFor.playerId, role: issuedFor.role, token },
        currentMembership: issuedFor,
        ...invalid,
      },
      status,
    );
    await flush();
    expect(readRoomMembershipToken(room.id)).toBe(token);
    expect(httpRequests()).toEqual([...expected, ["GET", roomUrl]]);
    requests.at(-1)!.respond(snapshot);
    await flush();
    expect(httpRequests()).toEqual([
      ...expected,
      ["GET", roomUrl],
      ["GET", `/api/rooms/${room.id}/me`],
    ]);
    expect(new Headers(requests.at(-1)!.init.headers).get("Authorization")).toBe(`Bearer ${token}`);
    requests.at(-1)!.respond(issuedFor);
    await flush();
    expect(router.state.location.pathname).toBe(`/rooms/${room.id}`);
    expect(view.querySelector("output")?.textContent).toBe(issuedFor.playerId);
    expect(requests).toHaveLength(expected.length + 2);
  },
);

const otherInstance = "00000000-0000-4000-8000-000000000099";
const otherToken = "b".repeat(64);
const lobbyPath = gameCatalog["four-reversi"].lobbyPath;
const roomPath = `/rooms/${room.id}`;
const entryUser = { ...profile, profileId: "00000000-0000-4000-8000-000000000030" };
const sessionHeaders = { "X-Supporter-Viewer-Ref": "entry-session" };
const guestEntryUser = guestProfile();
const guestSessionHeaders = { "X-Room-Entry-Session-Ref": "guest-entry-session" };
const accountSessions = () => requests.filter(({ url }) => url === "/api/account/session");
const roomCreations = () => requests.filter(({ url }) => url === "/api/rooms?snapshot=1");

function AccountLobby({ join = false, instanceId }: { join?: boolean; instanceId?: string }) {
  const entry = useRoomEntry();
  const account = useAccount();
  return (
    <>
      <p>{account.error ?? account.user?.name ?? "未ログイン"}</p>
      {entry.message && <p role="alert">{entry.message}</p>}
      <button
        type="button"
        disabled={entry.isSubmitting !== null}
        onClick={() => void entry.submitRoom(join ? "join" : "create", room.id, instanceId)}
      >
        {join ? "参加する" : "ルームを作る"}
      </button>
      <button
        type="button"
        onClick={() => {
          account.beginSignOut?.();
          account.update(null);
        }}
      >
        ログアウト
      </button>
      <Link to="/other">別の画面へ</Link>
    </>
  );
}

function InvitationRoom() {
  const invitation = useRoomInvitation(room, null, true, () => {});
  return (
    <>
      {invitation.message && <p role="alert">{invitation.message}</p>}
      <button type="button" disabled={invitation.busy} onClick={() => void invitation.submit()}>
        参加する
      </button>
      <Link to="/other">別の画面へ</Link>
    </>
  );
}

function EntryRoom() {
  const data = useLoaderData<RoomLoaderData>();
  return <output>{data.membership?.playerId}</output>;
}

async function mountAccountEntry({
  entryPoint = "create",
  otherLoader,
  user = entryUser,
  headers = sessionHeaders,
  instanceId,
  startEntry = true,
}: {
  entryPoint?: "friend" | "create" | "lobby-join" | "invitation";
  otherLoader?: () => Promise<null>;
  user?: AccountProfile;
  headers?: Record<string, string>;
  instanceId?: string;
  startEntry?: boolean;
} = {}) {
  const state =
    entryPoint === "friend"
      ? createFriendRoomIntent(room.settings, { profileId: user.profileId ?? null, legalVersion })
      : undefined;
  const initialPath = entryPoint === "invitation" ? "/invited" : lobbyPath;
  const router = createMemoryRouter(
    [
      {
        element: <AccountLayout />,
        children: [
          {
            path: lobbyPath,
            element: <AccountLobby join={entryPoint === "lobby-join"} instanceId={instanceId} />,
          },
          { path: "/invited", element: <InvitationRoom /> },
          { path: "/rooms/:id", loader: roomLoader, element: <EntryRoom /> },
          {
            path: "/other",
            loader: otherLoader,
            element: <Link to={roomPath}>ルームを開く</Link>,
          },
        ],
      },
    ],
    { initialEntries: [{ pathname: initialPath, state }] },
  );
  const view = render(<RouterProvider router={router} />);
  accountSessions()[0]!.respond({ user }, 200, headers);
  await flush();
  if (startEntry) {
    if (entryPoint !== "friend") press(view, entryPoint === "create" ? "ルームを作る" : "参加する");
    expect(accountSessions()).toHaveLength(2);
  }
  return { router, view };
}

test("復帰時の本人確認が失敗したら入室を送らず、その場で通信エラーを知らせる", async () => {
  const { router, view } = await mountAccountEntry({ startEntry: false });
  focusAfterSessionInterval();
  press(view, "ルームを作る");
  await flush();
  expect(accountSessions()).toHaveLength(2);
  expect(roomCreations()).toHaveLength(0);
  accountSessions()[1]!.respond({}, 503);
  await flush();
  expect(roomCreations()).toHaveLength(0);
  expect(router.state.location.pathname).toBe(lobbyPath);
  expect(document.body.textContent).toContain("通信に失敗しました。もう一度お試しください。");
  expect(view.querySelector<HTMLButtonElement>("button")!.disabled).toBe(false);
});

const roomEntryFailureRequests = [
  { entryPoint: "create", request: "作成POST" },
  { entryPoint: "lobby-join", request: "ロビー取得GET" },
  { entryPoint: "lobby-join", request: "ロビー参加POST" },
  { entryPoint: "invitation", request: "招待取得GET" },
  { entryPoint: "invitation", request: "招待参加POST" },
] as const;

test.each(
  roomEntryFailureRequests.flatMap(({ entryPoint, request }) =>
    ["通信失敗", "不正JSON"].flatMap((failure) =>
      ["入室の失敗", "フォーカス確認"].map((first) => ({ entryPoint, request, failure, first })),
    ),
  ),
)(
  "$request の $failure は $first が先着しても同じ本人に再試行を案内する",
  async ({ entryPoint, request, failure, first }) => {
    const roomReadFails = request.endsWith("GET");
    const { router, view } = await mountAccountEntry({
      entryPoint,
      instanceId: request === "ロビー取得GET" ? room.instanceId : undefined,
    });
    const initialPath = router.state.location.pathname;
    const invitation = entryPoint === "invitation";
    const create = entryPoint === "create";
    const getRoom = () =>
      requests.findLast(({ url }) => url === `/api${roomPath}?stamps=1&eliminatedHands=1`)!;
    const posts = () =>
      requests.filter(
        ({ url }) =>
          url === (create ? "/api/rooms?snapshot=1" : `/api${roomPath}/players?snapshot=1`),
      );
    const message = create
      ? "ルームを作成できませんでした。通信を確認して、もう一度お試しください。"
      : "ルームに参加できませんでした。通信を確認して、もう一度お試しください。";
    accountSessions()[1]!.respond({ user: entryUser }, 200, sessionHeaders);
    await flush();
    if (request === "招待参加POST") {
      getRoom().respond(snapshot);
      await flush();
    }

    const failed = roomReadFails ? getRoom() : posts()[0]!;
    const respondToFailure = () => {
      if (failure === "通信失敗") failed.reject(new TypeError("Failed to fetch"));
      else failed.respond(undefined, roomReadFails ? 200 : 201);
    };
    focusAfterSessionInterval();
    const confirmFocus = () =>
      accountSessions()[2]!.respond({ user: entryUser }, 200, sessionHeaders);
    const replies =
      first === "入室の失敗" ? [respondToFailure, confirmFocus] : [confirmFocus, respondToFailure];
    replies[0]!();
    await flush();
    expect(view.textContent).not.toContain(message);
    replies[1]!();
    await flush();
    expect(view.querySelector('[role="alert"]')?.textContent).toBe(message);
    expect(readRoomMembershipToken(room.id)).toBeNull();
    expect(router.state.location.pathname).toBe(initialPath);
    expect(posts()).toHaveLength(roomReadFails ? 0 : 1);

    press(view, create ? "ルームを作る" : "参加する");
    accountSessions()[3]!.respond({ user: entryUser }, 200, sessionHeaders);
    await flush();
    if (invitation || roomReadFails) {
      getRoom().respond(snapshot);
      await flush();
    }
    const member = create
      ? currentMembership
      : { ...currentMembership, playerId: room.players[1]!.id, role: "player" as const };
    posts()
      .at(-1)!
      .respond(
        {
          ...entry,
          membership: { playerId: member.playerId, role: member.role, token },
          currentMembership: member,
        },
        201,
      );
    await flush();
    expect(view.querySelector("output")?.textContent).toBe(member.playerId);
    expect(readRoomMembershipToken(room.id)).toBe(token);
    expect(router.state.location.pathname).toBe(roomPath);
  },
);

test.each(["別セッションの確定待ち", "別セッションへの切替後", "遷移先の取得中"])(
  "フォーカス確認に重なった古い失敗は%sに表示しない",
  async (boundary) => {
    const other = Promise.withResolvers<null>();
    const { router, view } = await mountAccountEntry({ otherLoader: () => other.promise });
    accountSessions()[1]!.respond({ user: entryUser }, 200, sessionHeaders);
    await flush();
    focusAfterSessionInterval();
    if (boundary === "遷移先の取得中") {
      act(() => view.querySelector<HTMLAnchorElement>('a[href="/other"]')!.click());
      expect(router.state.navigation.location?.pathname).toBe("/other");
    }
    const fail = () => roomCreations()[0]!.reject(new TypeError("Failed to fetch"));
    const verifyFocus = () =>
      accountSessions()[2]!.respond(
        { user: entryUser },
        200,
        boundary === "遷移先の取得中"
          ? sessionHeaders
          : { "X-Supporter-Viewer-Ref": "other-session" },
      );
    const replies =
      boundary === "別セッションへの切替後" ? [verifyFocus, fail] : [fail, verifyFocus];
    replies[0]!();
    await flush();
    replies[1]!();
    await flush();
    expect(view.querySelector('[role="alert"]')).toBeNull();
    expect(readRoomMembershipToken(room.id)).toBeNull();
    expect(router.state.location.pathname).toBe(lobbyPath);
    expect(roomCreations()).toHaveLength(1);
    if (boundary === "遷移先の取得中") {
      other.resolve(null);
      await flush();
      expect(router.state.location.pathname).toBe("/other");
    }
  },
);

test.each([
  { label: "ルーム作成", entryPoint: "create", existing: null, expected: null },
  { label: "友達と遊ぶ", entryPoint: "friend", existing: null, expected: token },
  {
    label: "友達と遊ぶ・保存済みの別トークン",
    entryPoint: "friend",
    existing: otherToken,
    expected: otherToken,
  },
  { label: "ロビーの参加", entryPoint: "lobby-join", existing: null, expected: null },
  { label: "招待からの参加", entryPoint: "invitation", existing: null, expected: null },
] as const)(
  "$label の応答は待機中の画面遷移を取り消さない",
  async ({ entryPoint, existing, expected }) => {
    const other = Promise.withResolvers<null>();
    const { router, view } = await mountAccountEntry({
      entryPoint,
      otherLoader: () => other.promise,
    });
    accountSessions()[1]!.respond({ user: entryUser }, 200, sessionHeaders);
    await flush();
    const member = { ...currentMembership, playerId: room.players[1]!.id, role: "player" as const };
    const snapshotUrl = `/api${roomPath}?stamps=1&eliminatedHands=1`;
    if (entryPoint === "invitation") {
      requests.find(({ url }) => url === snapshotUrl)!.respond(snapshot);
      await flush();
    }
    const join = entryPoint === "lobby-join" || entryPoint === "invitation";
    const post = requests.find(
      ({ url }) => url === (join ? `/api${roomPath}/players?snapshot=1` : "/api/rooms?snapshot=1"),
    );
    expect(post?.init.method).toBe("POST");
    if (existing) saveRoomMembershipToken(room.id, existing);

    act(() => view.querySelector<HTMLAnchorElement>('a[href="/other"]')!.click());
    expect(router.state.navigation.location?.pathname).toBe("/other");
    expect(router.state.location.pathname).toBe(
      entryPoint === "invitation" ? "/invited" : lobbyPath,
    );
    if (join)
      post!.respond({
        ...entry,
        membership: { playerId: member.playerId, role: member.role, token },
        currentMembership: member,
      });
    else post!.respond(entry, 201);
    await flush();
    expect(router.state.navigation.location?.pathname).toBe("/other");
    expect(readRoomMembershipToken(room.id)).toBe(expected);
    expect(view.querySelector("output")).toBeNull();

    other.resolve(null);
    await flush();
    expect(router.state.location.pathname).toBe("/other");
    act(() => view.querySelector<HTMLAnchorElement>(`a[href="${roomPath}"]`)!.click());
    const snapshotRequest = requests
      .slice(requests.indexOf(post!) + 1)
      .find(({ url }) => url === snapshotUrl);
    expect(snapshotRequest).toBeDefined();
    snapshotRequest!.respond(snapshot);
    await flush();
    const membershipRequest = requests.find(({ url }) => url === `/api${roomPath}/me`);
    if (expected) {
      expect(new Headers(membershipRequest?.init.headers).get("Authorization")).toBe(
        `Bearer ${expected}`,
      );
      membershipRequest!.respond(currentMembership);
      await flush();
    } else {
      expect(membershipRequest).toBeUndefined();
    }
    expect(router.state.location.pathname).toBe(roomPath);
  },
);

test.each(["入室", "フォーカス"])(
  "入室前の本人確認が一致すれば一度だけ作成する（%sのGETが先着）",
  async (first) => {
    const { router, view } = await mountAccountEntry();
    const entrySession = accountSessions()[1]!;
    focusAfterSessionInterval();
    const focusSession = accountSessions()[2]!;
    const focusedUser = { ...entryUser, name: "フォーカスで確認した名前" };
    const replyEntry = () => entrySession.respond({ user: entryUser }, 200, sessionHeaders);
    const replyFocus = () => focusSession.respond({ user: focusedUser }, 200, sessionHeaders);
    const replies = first === "入室" ? [replyEntry, replyFocus] : [replyFocus, replyEntry];
    replies[0]!();
    await flush();
    expect(roomCreations()).toHaveLength(0);

    replies[1]!();
    await flush();
    expect(view.textContent).toContain(focusedUser.name);
    expect(roomCreations()).toHaveLength(1);
    roomCreations()[0]!.respond(entry, 201);
    await flush();
    expect(router.state.location.pathname).toBe(roomPath);
    expect(view.querySelector("output")?.textContent).toBe(membership.playerId);
    expect(readRoomMembershipToken(room.id)).toBe(token);
    expect(roomCreations()).toHaveLength(1);
    expect(accountSessions()).toHaveLength(3);
  },
);

const focusAccounts = [
  { label: "登録者", user: entryUser, headers: sessionHeaders },
  { label: "ゲスト", user: guestEntryUser, headers: guestSessionHeaders },
] as const;
const focusEntryCases = focusAccounts.flatMap((account) =>
  (["create", "lobby-join", "invitation"] as const).flatMap((entryPoint) =>
    (["GET", "POST"] as const).flatMap((phase) =>
      [true, false].map((entryFirst) => ({ ...account, entryPoint, phase, entryFirst })),
    ),
  ),
);

test.each(focusEntryCases)(
  "$label の $entryPoint は復帰と別タブからの再確認と競合する $phase を1回だけ反映する（入室側先着 $entryFirst）",
  async ({ user, headers, entryPoint, phase, entryFirst }) => {
    const { router, view } = await mountAccountEntry({ entryPoint, user, headers });
    const preflight = accountSessions()[1]!;
    const join = entryPoint !== "create";
    const posts = () =>
      requests.filter(
        ({ url }) =>
          url === (join ? `/api${roomPath}/players?snapshot=1` : "/api/rooms?snapshot=1"),
      );
    const member = join
      ? { ...currentMembership, playerId: room.players[1]!.id, role: "player" as const }
      : currentMembership;
    const respondToPost = () =>
      posts()[0]!.respond(
        {
          ...entry,
          membership: { playerId: member.playerId, role: member.role, token },
          currentMembership: member,
        },
        201,
      );
    const respondToGet = () => preflight.respond({ user }, 200, headers);
    async function finishRoomIdentityCheck() {
      await flush();
      if (entryPoint === "invitation") {
        requests
          .find(({ url }) => url === `/api${roomPath}?stamps=1&eliminatedHands=1`)!
          .respond(snapshot);
        await flush();
      }
    }
    if (phase === "POST") {
      respondToGet();
      await finishRoomIdentityCheck();
      expect(posts()).toHaveLength(1);
    }

    const focus = () => focusAfterSessionInterval();
    focus();
    accountSessions()[2]!.respond({ user }, 200, headers);
    await flush();
    focus();
    if (entryFirst) {
      if (phase === "GET") respondToGet();
      else respondToPost();
      await flush();
      expect(posts()).toHaveLength(phase === "GET" ? 0 : 1);
      expect(readRoomMembershipToken(room.id)).toBeNull();
    }
    receiveSessionNotice(null);
    expect(accountSessions()[3]!.init.signal?.aborted).toBe(true);
    accountSessions()[3]!.respond({ user: null });
    accountSessions()[4]!.respond({ user }, 200, headers);
    await flush();
    if (!entryFirst) {
      if (phase === "GET") respondToGet();
      else respondToPost();
    }
    if (phase === "GET") {
      await finishRoomIdentityCheck();
      respondToPost();
    }
    await flush();
    expect(router.state.location.pathname).toBe(roomPath);
    expect(view.querySelector("output")?.textContent).toBe(member.playerId);
    expect(readRoomMembershipToken(room.id)).toBe(token);
    expect(posts()).toHaveLength(1);
    expect(accountSessions()).toHaveLength(5);
  },
);

test.each(
  focusAccounts.flatMap((account) =>
    ["別セッション", "照会失敗", "プロフィール不一致", "ログアウト", "履歴キャッシュ"].flatMap(
      (boundary) => (["GET", "POST"] as const).map((phase) => ({ ...account, boundary, phase })),
    ),
  ),
)(
  "$label の $phase は途中の $boundary 後に元の参照を確認しても引き継がない",
  async ({ user, headers, boundary, phase }) => {
    const { router, view } = await mountAccountEntry({ user, headers });
    const preflight = accountSessions()[1]!;
    if (phase === "POST") {
      preflight.respond({ user }, 200, headers);
      await flush();
      expect(roomCreations()).toHaveLength(1);
    }
    if (boundary === "ログアウト") press(view, "ログアウト");
    if (boundary === "履歴キャッシュ") {
      act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    } else {
      focusAfterSessionInterval();
    }
    const header = user.isGuest ? "X-Room-Entry-Session-Ref" : "X-Supporter-Viewer-Ref";
    accountSessions()[2]!.respond(
      { user: boundary === "プロフィール不一致" ? { ...user, profileId: otherInstance } : user },
      boundary === "照会失敗" ? 503 : 200,
      boundary === "別セッション" ? { [header]: "other-session" } : headers,
    );
    await flush();
    focusAfterSessionInterval();
    accountSessions()[3]!.respond({ user }, 200, headers);
    await flush();
    if (phase === "GET") preflight.respond({ user }, 200, headers);
    else roomCreations()[0]!.respond(entry, 201);
    await flush();
    expect(roomCreations()).toHaveLength(phase === "GET" ? 0 : 1);
    expect(router.state.location.pathname).toBe(lobbyPath);
    expect(readRoomMembershipToken(room.id)).toBeNull();
  },
);

test.each([...focusAccounts])(
  "$label は同じセッションの既存席をフォーカス確認後も使う",
  async ({ user, headers }) => {
    saveRoomMembershipToken(room.id, token);
    const { router, view } = await mountAccountEntry({ entryPoint: "lobby-join", user, headers });
    accountSessions()[1]!.respond({ user }, 200, headers);
    await flush();
    const membershipReads = () => requests.filter(({ url }) => url === `/api${roomPath}/me`);
    focusAfterSessionInterval();
    membershipReads()[0]!.respond(currentMembership);
    await flush();
    expect(router.state.location.pathname).toBe(lobbyPath);
    accountSessions()[2]!.respond({ user }, 200, headers);
    await flush();
    requests
      .find(({ url }) => url === `/api${roomPath}?stamps=1&eliminatedHands=1`)!
      .respond(snapshot);
    await flush();
    membershipReads()[1]!.respond(currentMembership);
    await flush();
    expect(router.state.location.pathname).toBe(roomPath);
    expect(view.querySelector("output")?.textContent).toBe(membership.playerId);
    expect(readRoomMembershipToken(room.id)).toBe(token);
    expect(
      requests.filter(({ url, init }) => url.startsWith("/api/rooms") && init.method === "POST"),
    ).toHaveLength(0);
  },
);

test.each([
  "プロフィールID不一致",
  "本人参照不一致",
  "入室GETの失敗",
  "フォーカスGETの失敗",
  "履歴キャッシュからの復元",
  "ログアウト",
])("入室前の競合を引き継がない（%s）", async (scenario) => {
  const { router, view } = await mountAccountEntry();
  const entrySession = accountSessions()[1]!;
  focusAfterSessionInterval();
  const focusSession = accountSessions()[2]!;
  const focusUser =
    scenario === "プロフィールID不一致"
      ? { ...entryUser, profileId: otherInstance, name: "別の本人" }
      : entryUser;
  focusSession.respond(
    { user: focusUser },
    scenario === "フォーカスGETの失敗" ? 503 : 200,
    scenario === "本人参照不一致" ? { "X-Supporter-Viewer-Ref": "other-session" } : sessionHeaders,
  );
  await flush();

  if (scenario === "履歴キャッシュからの復元") {
    act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    accountSessions()[3]!.respond({ user: entryUser }, 200, sessionHeaders);
    await flush();
  }
  if (scenario === "ログアウト") press(view, "ログアウト");
  entrySession.respond(
    { user: entryUser },
    scenario === "入室GETの失敗" ? 503 : 200,
    sessionHeaders,
  );
  await flush();
  expect(roomCreations()).toHaveLength(0);
  expect(router.state.location.pathname).toBe(lobbyPath);
  expect(readRoomMembershipToken(room.id)).toBeNull();
  if (scenario === "ログアウト") expect(view.textContent).toContain("未ログイン");
  if (scenario === "プロフィールID不一致") expect(view.textContent).toContain(focusUser.name);
  if (scenario === "フォーカスGETの失敗") expect(view.textContent).toContain(entryUser.name);
});

test.each([
  ["snapshot の省略", { snapshot: undefined }],
  ["本人資格の省略", { currentMembership: undefined }],
  ["応答内の部屋番号不一致", { snapshot: { ...snapshot, room: { ...room, id: "54321" } } }],
  [
    "応答内の世代不一致",
    { snapshot: { ...snapshot, room: { ...room, instanceId: otherInstance } } },
  ],
  [
    "応答内の本人ID不一致",
    { currentMembership: { ...currentMembership, playerId: otherInstance } },
  ],
  ["応答内の役割不一致", { currentMembership: { ...currentMembership, role: "player" } }],
  [
    "本人の席が消えた",
    { snapshot: { ...snapshot, room: { ...room, players: room.players.slice(1) } } },
  ],
  ["受信から10秒超過", {}],
  ["保存トークン不一致", {}],
  ["招待URLの世代不一致", {}],
  ["マッチングの復旧参照", {}],
  ["大会の復旧参照", {}],
] as const)("%s のときはルームと本人資格を再取得する", async (reason, fields) => {
  const chunk = Promise.withResolvers<void>();
  const invited = reason === "招待URLの世代不一致";
  const { router, view } = mountEntry(profile, "create", async (args) => {
    await chunk.promise;
    if (!invited) return roomLoader(args);
    const url = new URL(args.request.url);
    url.searchParams.set("invite", otherInstance);
    return roomLoader({ ...args, url, request: new Request(url, { signal: args.request.signal }) });
  });
  press(view, "進む");
  requests[0]!.respond({ user: profile });
  await flush();
  requests[1]!.respond({ ...entry, ...fields }, 201);
  await flush();
  if (reason === "受信から10秒超過") clock.advance(10_001);
  if (reason === "保存トークン不一致") saveRoomMembershipToken(room.id, otherToken);
  const reference = { roomId: room.id, instanceId: otherInstance, operationId: otherInstance };
  if (reason === "マッチングの復旧参照")
    expect(
      saveMatchmakingRoom({
        ...reference,
        identity: otherInstance,
        controllerId: otherInstance,
        version: 1,
      }),
    ).toBe(true);
  if (reason === "大会の復旧参照")
    expect(saveTournamentRoom({ ...reference, tournamentId: 1, identity: profile.username! })).toBe(
      true,
    );
  chunk.resolve();
  await flush();
  expect(requests[2]?.url).toBe(`/api/rooms/${room.id}?stamps=1&eliminatedHands=1`);
  const fetchedRoom = invited ? { ...room, instanceId: otherInstance } : room;
  requests[2]!.respond({ ...snapshot, room: fetchedRoom });
  await flush();
  expect(requests[3]?.url).toBe(`/api/rooms/${room.id}/me`);
  expect(new Headers(requests[3]!.init.headers).get("Authorization")).toBe(
    `Bearer ${reason === "保存トークン不一致" ? otherToken : token}`,
  );
  requests[3]!.respond(membership);
  await flush();
  expect(router.state.loaderData.room).toMatchObject({ room: fetchedRoom, membership, invited });
  expect(view.querySelector("output")?.textContent).toBe(membership.playerId);
  expect(requests).toHaveLength(4);
});
