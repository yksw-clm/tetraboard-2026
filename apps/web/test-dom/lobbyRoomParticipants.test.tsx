import { expect, test } from "bun:test";
import { MemoryRouter } from "react-router";
import type { LobbyRoomCard as RoomCardData } from "@tetraboard/protocol/general-lobby";
import { LobbyRoomCard } from "../src/features/lobby/LobbyRoomCard";
import { PlayerProfileProvider } from "../src/features/players/PlayerProfileProvider";
import { act, clock, flush, render, rerender, requests } from "./harness";

const profileRequests = () => requests.filter(({ url }) => url.startsWith("/api/player-profile?"));
const instanceId = "11111111-1111-4111-8111-111111111111";
const firstPlayerId = "22222222-2222-4222-8222-222222222222";
const secondPlayerId = "33333333-3333-4333-8333-333333333333";
const room: RoomCardData = {
  id: "12345",
  instanceId,
  game: "four-shogi",
  mode: "doubles",
  status: "waiting",
  hostName: "同じ名前",
  hostAvatarUrl: null,
  profileTarget: null,
  timeControl: { mainTimeMs: 300000, byoyomiMs: 30000 },
  humanCount: 2,
  cpuCount: 1,
  capacity: 4,
  openSeats: 1,
  updatedAtMs: 1,
  participants: [
    ...[firstPlayerId, secondPlayerId].map((playerId) => ({
      kind: "human" as const,
      avatarUrl: null,
      profileTarget: { source: "room" as const, roomId: "12345", instanceId, playerId },
    })),
    { kind: "cpu", level: 2 },
  ],
};
const profile = {
  kind: "account",
  profileId: "44444444-4444-4444-8444-444444444444",
  game: "four-shogi",
  name: "同じ名前",
  username: "first_player",
  avatarUrl: null,
  stats: { singles: { total: 3, first: 1 }, doubles: { total: 4, wins: 2 } },
};
const renderCard = (data = room, gameLink = false) => (
  <MemoryRouter>
    <PlayerProfileProvider>
      <LobbyRoomCard room={data} gameLink={gameLink}>
        <span>観戦操作</span>
      </LobbyRoomCard>
    </PlayerProfileProvider>
  </MemoryRouter>
);
const enter = (element: HTMLElement) =>
  act(() =>
    element.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })),
  );
const leave = (element: HTMLElement) =>
  act(() =>
    element.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" })),
  );
const region = () => document.querySelector<HTMLElement>('[role="region"]');

for (const gameLink of [false, true]) {
  test(`${gameLink ? "総合" : "ゲーム別"}の参加者アイコンは本人ごとの既存プロフィールをhoverで開き、CPUは通信しない`, async () => {
    const view = render(renderCard(room, gameLink));
    const group = view.querySelector<HTMLElement>('[role="group"]')!;
    expect(group.getAttribute("aria-label")).toBe("人間2人、CPU1人、空席1席");
    const [first, second, cpu] = [...group.querySelectorAll<HTMLButtonElement>("button")];
    expect(group.querySelectorAll("button")).toHaveLength(3);
    expect(first!.getAttribute("aria-label")).toBe("ルーム12345の参加者1のプレイヤー情報");
    expect(second!.getAttribute("aria-label")).toBe("ルーム12345の参加者2のプレイヤー情報");
    expect(profileRequests()).toHaveLength(0);
    enter(first!);
    clock.advance(299);
    expect(profileRequests()).toHaveLength(0);
    clock.advance(1);
    await flush();
    expect(profileRequests()).toHaveLength(1);
    const firstQuery = new URL(profileRequests()[0]!.url, "https://tetraboard.test").searchParams;
    expect(firstQuery.get("source")).toBe("room");
    expect(firstQuery.get("roomId")).toBe(room.id);
    expect(firstQuery.get("instanceId")).toBe(instanceId);
    expect(firstQuery.get("playerId")).toBe(firstPlayerId);
    expect(firstQuery.get("game")).toBe("four-shogi");
    profileRequests()[0]!.respond(profile);
    await flush();
    expect(region()?.textContent).toContain("first_player");
    expect(region()?.textContent).toContain("ダブルス");

    leave(first!);
    enter(second!);
    clock.advance(300);
    await flush();
    expect(profileRequests()).toHaveLength(2);
    expect(
      new URL(profileRequests()[1]!.url, "https://tetraboard.test").searchParams.get("playerId"),
    ).toBe(secondPlayerId);
    profileRequests()[1]!.respond({ kind: "guest", name: "同じ名前", avatarUrl: null });
    await flush();
    expect(region()?.querySelector("p")?.textContent).toBe("同じ名前ゲスト");
    expect(region()?.textContent).toContain("ID・戦績なし");
    leave(second!);
    enter(cpu!);
    clock.advance(300);
    await flush();
    expect(profileRequests()).toHaveLength(2);
    expect(region()?.textContent).toContain("CPU Lv2");
    expect(region()?.textContent).toContain("戦績集計対象外");
  });
}

test("退会した席と空席は操作対象にせず、開いていた参加者カードも閉じる", async () => {
  const view = render(renderCard());
  const first = view.querySelector<HTMLButtonElement>(
    '[aria-label="ルーム12345の参加者1のプレイヤー情報"]',
  )!;
  act(() => first.click());
  await flush();
  profileRequests()[0]!.respond(profile);
  await flush();
  expect(region()?.textContent).toContain("first_player");
  rerender(
    view,
    renderCard({
      ...room,
      participants: [
        { kind: "human", avatarUrl: null, retired: true, profileTarget: null },
        ...room.participants.slice(1),
      ],
    }),
  );
  clock.advance(500);
  await flush();
  expect(region()).toBeNull();
  const group = view.querySelector<HTMLElement>('[role="group"]')!;
  expect(group.querySelectorAll("button")).toHaveLength(2);
  expect(group.querySelector('[aria-label="ルーム12345の参加者1のプレイヤー情報"]')).toBeNull();
  const retiredIcon = group.querySelector('[data-testid="player-avatar"]')!;
  const emptySeat = group.querySelector('[class*="border-dashed"]')!;
  enter(retiredIcon as HTMLElement);
  enter(emptySeat as HTMLElement);
  clock.advance(300);
  await flush();
  expect(profileRequests()).toHaveLength(1);
  expect(region()).toBeNull();
});

const namedRoom = {
  ...room,
  matchKind: "normal" as const,
  roomName: "誰でもどうぞ",
  profileTarget: {
    source: "room" as const,
    roomId: room.id,
    instanceId,
    playerId: firstPlayerId,
  },
};
const crownSelector = '[data-testid="host-crown"]';

for (const gameLink of [false, true]) {
  const lobby = gameLink ? "総合" : "ゲーム別";
  test(`${lobby}ロビーの通常ルームはルーム名を優先し、現在のホストのアイコンに王冠を付ける`, async () => {
    const view = render(renderCard(namedRoom, gameLink));
    const hostNameButton = 'button[aria-label="同じ名前のプレイヤー情報"]';
    const participantButtons = () =>
      view.querySelectorAll<HTMLButtonElement>('[role="group"] button');
    expect(view.querySelector("strong")?.textContent).toBe("誰でもどうぞ");
    expect(view.querySelector(hostNameButton)).toBeNull();
    expect(view.textContent).not.toContain(room.hostName!);

    for (const roomName of [namedRoom.roomName, undefined]) {
      rerender(view, renderCard({ ...namedRoom, roomName }, gameLink));
      const [first, second] = participantButtons();
      expect(first?.getAttribute("aria-label")).toBe(
        "ルーム12345の参加者1（ホスト）のプレイヤー情報",
      );
      expect(second?.getAttribute("aria-label")).toBe("ルーム12345の参加者2のプレイヤー情報");
      expect(view.querySelectorAll(crownSelector)).toHaveLength(1);
      expect(first?.querySelector(crownSelector)?.getAttribute("aria-hidden")).toBe("true");
      expect(
        first?.querySelector('[data-testid="player-avatar"]')?.classList.contains("size-7"),
      ).toBe(true);
    }
    const heading = view.querySelector("strong");
    expect(heading?.textContent).toBe("同じ名前の部屋");
    expect(heading?.querySelector(hostNameButton)?.textContent).toBe("同じ名前");

    rerender(
      view,
      renderCard(
        { ...namedRoom, profileTarget: { ...namedRoom.profileTarget, playerId: secondPlayerId } },
        gameLink,
      ),
    );
    const [first, second] = participantButtons();
    expect(first?.getAttribute("aria-label")).toBe("ルーム12345の参加者1のプレイヤー情報");
    expect(second?.getAttribute("aria-label")).toBe(
      "ルーム12345の参加者2（ホスト）のプレイヤー情報",
    );
    expect(view.querySelectorAll(crownSelector)).toHaveLength(1);
    expect(first?.querySelector(crownSelector)).toBeNull();
    expect(second?.querySelector(crownSelector)).not.toBeNull();

    enter(second!);
    clock.advance(299);
    expect(profileRequests()).toHaveLength(0);
    clock.advance(1);
    await flush();
    expect(profileRequests()).toHaveLength(1);
    expect(
      new URL(profileRequests()[0]!.url, "https://tetraboard.test").searchParams.get("playerId"),
    ).toBe(secondPlayerId);
  });

  test(`${lobby}ロビーで大会・レート戦、種別不明・未指定、ホストを特定できない通常ルームには王冠を付けない`, () => {
    const view = render(renderCard(namedRoom, gameLink));
    const retiredRoom: RoomCardData = {
      ...namedRoom,
      participants: [
        { kind: "human", avatarUrl: null, retired: true, profileTarget: null },
        ...room.participants.slice(1),
      ],
    };
    for (const [data, title] of [
      [{ ...namedRoom, matchKind: "rated", matchSequence: 3 }, "レート戦 #3"],
      [{ ...namedRoom, matchKind: "tournament", matchSequence: 2 }, "大会2局目"],
      [{ ...namedRoom, matchKind: "unknown" }, namedRoom.roomName],
      [{ ...room, profileTarget: namedRoom.profileTarget }, "同じ名前の部屋"],
      [{ ...namedRoom, profileTarget: null }, namedRoom.roomName],
      [{ ...namedRoom, profileTarget: undefined }, namedRoom.roomName],
      [retiredRoom, namedRoom.roomName],
    ] satisfies [RoomCardData, string][]) {
      rerender(view, renderCard(data, gameLink));
      expect(view.querySelector("strong")?.textContent).toBe(title);
      expect(view.querySelectorAll(crownSelector)).toHaveLength(0);
      const group = view.querySelector('[role="group"]')!;
      expect(group.querySelectorAll('button[aria-label*="（ホスト）"]')).toHaveLength(0);
      expect(
        group.querySelector('button[aria-label="ルーム12345の参加者2のプレイヤー情報"]'),
      ).not.toBeNull();
    }
  });
}
