import { expect, test } from "bun:test";
import { useGeneralLobbyRooms } from "../src/features/lobby/useGeneralLobbyRooms";
import { GeneralLobbyPage } from "../src/features/lobby/GeneralLobbyPage";
import { GeneralLobbyRooms } from "../src/features/lobby/GeneralLobbyRooms";
import { clock, flush, requests, renderHook, act, render, wrap, press } from "./harness";
import { gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { useLocation } from "react-router";
import { Profiler } from "react";
const room = {
  id: "12345",
  instanceId: "11111111-1111-4111-8111-111111111111",
  game: "four-reversi" as const,
  mode: "singles" as const,
  timeControl: { mainTimeMs: 300000, byoyomiMs: 30000 },
  status: "waiting" as const,
  hostName: "募集者",
  humanCount: 4,
  cpuCount: 0,
  capacity: 4,
  openSeats: 0,
  updatedAtMs: 1,
  participants: Array.from({ length: 4 }, () => ({
    kind: "human" as const,
    avatarUrl: null,
    profileTarget: null,
  })),
};
function visibility(value: string) {
  Object.defineProperty(document, "visibilityState", { configurable: true, value });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}
test("公開ルームは10秒ごとと復帰時に読み直し、同じ一覧では描画しない", async () => {
  function Rooms() {
    return <GeneralLobbyRooms page={useGeneralLobbyRooms()} onRoomAction={() => {}} />;
  }
  let commits = 0;
  const view = render(
    wrap()(
      <Profiler id="rooms" onRender={() => commits++}>
        <Rooms />
      </Profiler>,
    ),
  );
  const rooms = { rooms: [room], nextCursor: null, totalCount: 1 };
  clock.advance(0);
  requests[0]!.respond(rooms);
  await flush();
  const initialCommits = commits;
  clock.advance(9999);
  expect(requests).toHaveLength(1);
  clock.advance(1);
  expect(requests).toHaveLength(2);
  requests[1]!.respond(rooms);
  await flush();
  expect(commits).toBe(initialCommits);

  visibility("hidden");
  visibility("visible");
  expect(requests).toHaveLength(3);
  requests[2]!.respond({ ...rooms, rooms: [{ ...room, hostName: "新しい募集者" }] });
  await flush();
  expect(view.textContent).toContain("新しい募集者");
});

test("自動更新中は空表示とカードを保持し、手動更新だけ一覧のスピナーを表示", async () => {
  visibility("visible");
  function Page() {
    const page = useGeneralLobbyRooms();
    return <GeneralLobbyRooms page={page} onRoomAction={() => {}} />;
  }
  const view = render(wrap()(<Page />));
  clock.advance(0);
  requests.at(-1)!.respond({ rooms: [], nextCursor: null, totalCount: 0 });
  await flush();
  const empty = view.querySelector("h3")!;
  clock.advance(10000);
  expect(view.querySelector("h3")).toBe(empty);
  expect(view.querySelector('[role="status"]')).toBeNull();
  requests.at(-1)!.respond({ rooms: [room], nextCursor: null, totalCount: 1 });
  await flush();
  const card = view.querySelector<HTMLLIElement>('ul[aria-label="公開ルーム一覧"] li')!;
  expect(card.querySelector('a[href="/games/four-reversi"]')?.textContent).toBe("四人リバーシ");
  clock.advance(10000);
  expect(view.querySelector("li")).toBe(card);
  expect(view.querySelector('[role="status"]')).toBeNull();
  requests.at(-1)!.respond({ rooms: [room], nextCursor: null, totalCount: 1 });
  await flush();
  press(view, "更新");
  expect(
    view.querySelector('[role="status"][aria-label="公開ルームを更新しています"]'),
  ).not.toBeNull();
  expect(view.querySelector("li")).toBe(card);
  requests.at(-1)!.respond({ message: "更新失敗" }, 503);
  await flush();
  expect(view.querySelector("li")).toBe(card);
  expect(view.querySelector('[role="status"]')).toBeNull();
});
test("初回失敗では空と断定せず、成功した0件表示は更新失敗でも保持する", async () => {
  visibility("visible");
  function Page() {
    const page = useGeneralLobbyRooms();
    return <GeneralLobbyRooms page={page} onRoomAction={() => {}} />;
  }
  const view = render(wrap()(<Page />));
  clock.advance(0);
  requests.at(-1)!.respond({ message: "初回失敗" }, 503);
  await flush();
  expect(view.querySelector("h3")).toBeNull();
  expect(view.querySelector('[role="status"]')).toBeNull();
  expect(view.querySelector('[role="alert"]')?.textContent).toContain("初回失敗");
  press(view, "更新");
  requests.at(-1)!.respond({ rooms: [], nextCursor: null, totalCount: 0 });
  await flush();
  act(() => view.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  const empty = view.querySelector("h3")!;
  expect(empty.textContent).toBe("参加できる公開ルームはありません");
  press(view, "更新");
  requests.at(-1)!.respond({ message: "更新失敗" }, 503);
  await flush();
  expect(view.querySelector("h3")).toBe(empty);
  expect(view.querySelector('[role="alert"]')?.textContent).toContain("更新失敗");
  expect(view.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
});
test("ホームの通常選択とルーム作成のゲーム選択は同じロビーへ移動し、作成時だけ意図を渡す", async () => {
  function Page() {
    const location = useLocation();
    return (
      <>
        <GeneralLobbyPage />
        <output>{JSON.stringify({ path: location.pathname, state: location.state })}</output>
      </>
    );
  }
  const view = render(wrap()(<Page />));
  const gameList = view.querySelector('section[aria-labelledby="game-list-title"]')!;
  expect(gameList.querySelectorAll('a[href^="/games/"]')).toHaveLength(gameIds.length);
  expect(view.querySelector("h1")!.getAttribute("aria-label")).toBe("TetraBoard");
  expect(view.querySelector('h1 [role="img"]')?.getAttribute("aria-label")).toBe("TetraBoard");
  const mark = 'img[src="/assets/brand/tetraboard-mark.svg"][alt=""]';
  expect(view.querySelector("h1")?.parentElement?.querySelector(mark)).not.toBeNull();
  const headerLogo = view.querySelector('header a[aria-label="TetraBoard 総合ロビー"]')!;
  expect(headerLogo.querySelector(mark)).not.toBeNull();
  expect(headerLogo.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("TetraBoard");
  expect(view.querySelector('img[src="/favicon.ico"]')).toBeNull();
  const heading = gameList.querySelector("h2")!;
  const guide = heading.parentElement!.querySelector<HTMLAnchorElement>('a[href="/how-to-play"]')!;
  expect(guide.textContent).toBe("遊び方ガイド");
  act(() => guide.click());
  expect(JSON.parse(view.querySelector("output")!.textContent!).path).toBe("/how-to-play");
  act(() => gameList.querySelector<HTMLAnchorElement>('a[href="/games/shogi"]')!.click());
  expect(JSON.parse(view.querySelector("output")!.textContent!)).toEqual({
    path: "/games/shogi",
    state: null,
  });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  press(view, "ルームを作る");
  await flush();
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.querySelectorAll("a")).toHaveLength(gameIds.length);
  expect(dialog.textContent).not.toMatch(/レート|受付/);
  for (const game of gameIds) {
    const link = dialog.querySelector<HTMLAnchorElement>(
      `a[href="${gameCatalog[game].lobbyPath}"]`,
    )!;
    act(() => link.click());
    await flush();
    expect(JSON.parse(view.querySelector("output")!.textContent!)).toEqual({
      path: gameCatalog[game].lobbyPath,
      state: { roomEntryIntent: "create" },
    });
  }
  expect(requests.some((request) => request.init.method === "POST")).toBe(false);
});
test("満室の参加は表示・無効、定員フィルターと取得失敗は既存一覧を保つ", async () => {
  function Page() {
    const page = useGeneralLobbyRooms();
    return <GeneralLobbyRooms page={page} onRoomAction={() => {}} />;
  }
  const view = render(wrap()(<Page />));
  clock.advance(0);
  requests[0].respond({ rooms: [room], nextCursor: null, totalCount: 1 });
  await flush();
  const join = view.querySelector<HTMLButtonElement>('button[aria-label="ルーム 12345 に参加"]');
  expect(join).not.toBeNull();
  expect(join!.disabled).toBe(true);
  press(view, "二人用");
  clock.advance(0);
  expect(requests.at(-1)!.url).toContain("capacity=2");
  requests.at(-1)!.respond({ rooms: [], nextCursor: null, totalCount: 0 });
  await flush();
  expect(view.textContent).toContain("二人用の公開ルームはありません");
});
test("全件取得は非表示で中断し、復帰時は先頭から読み直して古い途中応答を破棄する", async () => {
  visibility("visible");
  const hook = renderHook(() => useGeneralLobbyRooms(), undefined);
  clock.advance(0);
  requests[0].respond({ rooms: [room], nextCursor: "0:1:12345", totalCount: 2 });
  await flush();
  const interrupted = requests[1]!;
  expect(hook.current.rooms).toHaveLength(0);
  visibility("hidden");
  expect(interrupted.init.signal?.aborted).toBe(true);
  const count = requests.length;
  clock.advance(20000);
  expect(requests).toHaveLength(count);
  visibility("visible");
  expect(requests.at(-1)!.url).not.toContain("cursor=");
  interrupted.respond({ rooms: [{ ...room, id: "23456" }], nextCursor: null, totalCount: 2 });
  await flush();
  expect(hook.current.rooms).toHaveLength(0);
  requests.at(-1)!.respond({ rooms: [room], nextCursor: "0:1:12345", totalCount: 2 });
  await flush();
  requests.at(-1)!.respond({ rooms: [{ ...room, id: "23456" }], nextCursor: null, totalCount: 2 });
  await flush();
  expect(hook.current.rooms).toHaveLength(2);
  visibility("visible");
  requests.at(-1)!.respond({ message: "失敗しました" }, 503);
  await flush();
  expect(hook.current.rooms).toHaveLength(2);
  expect(hook.current.error).toBe("失敗しました");
});
test("総合の定員変更は途中の全件取得を中断し、新しい定員だけを取り直す", async () => {
  visibility("visible");
  const hook = renderHook(() => useGeneralLobbyRooms(), undefined);
  clock.advance(0);
  requests[0]!.respond({ rooms: [room], nextCursor: "0:1:12345", totalCount: 2 });
  await flush();
  const old = requests[1]!;
  act(() => {
    hook.current.changeJoinable(true);
    hook.current.changeCapacity(2);
  });
  expect(old.init.signal?.aborted).toBe(true);
  clock.advance(0);
  const current = requests.at(-1)!;
  expect(current.url).toContain("capacity=2");
  expect(current.url).not.toContain("joinable=");
  old.respond({ rooms: [room], nextCursor: null, totalCount: 2 });
  await flush();
  expect(hook.current.rooms).toHaveLength(0);
  current.respond({
    rooms: [
      {
        ...room,
        id: "23456",
        game: "reversi",
        mode: undefined,
        capacity: 2,
        humanCount: 1,
        openSeats: 1,
        participants: [room.participants[0]],
      },
    ],
    nextCursor: null,
    totalCount: 1,
  });
  await flush();
  expect(hook.current.rooms.map((entry) => entry.id)).toEqual(["23456"]);
  expect(hook.current.totalCount).toBe(1);
  expect(hook.current.joinable).toBe(true);
});
