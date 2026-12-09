import { expect, spyOn, test } from "bun:test";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
  fourReversiMatchDetailSchema,
  fourShogiMatchDetailSchema,
  matchSummarySchema,
  publicMatchDetailSchema,
} from "@tetraboard/protocol";
import { gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { matchPostText } from "@tetraboard/protocol/match-sharing";
import { reversiArchives, shogiArchives } from "../../../test-fixtures/matches";
import fourGomokuArchive from "../../../test-fixtures/matches/four-gomoku-singles-ranked.json";
import gomokuArchive from "../../../test-fixtures/matches/gomoku-on-five.json";
import reversiArchive from "../../../test-fixtures/matches/reversi-standard-draw.json";
import FourReversiMatchReplayView from "../src/features/room/FourReversiMatchReplayView";
import FourShogiMatchReplayView from "../src/features/room/FourShogiMatchReplayView";
// 遅延読み込みされるViewを先に評価し、actの中で描画を待てるようにします。
import "../src/features/room/FourGomokuMatchReplayView";
import "../src/features/room/GomokuMatchReplayView";
import "../src/features/room/ReversiMatchReplayView";
import "../src/features/room/ShogiMatchReplayView";
import "../src/shared/BoardAppearanceProvider";
import { MatchReplayErrorPage, MatchReplayPage } from "../src/features/room/MatchReplayPage";
import { SavedMatchReplayView } from "../src/features/room/SavedMatchReplayView";
import { matchReplayLoader, publicMatchReplayLoader } from "../src/features/room/matchReplayLoader";
import { initialReplayIndex } from "../src/features/room/initialReplayIndex";
import { fetchFourShogiMatchReplay } from "../src/features/room/fourShogiMatchReplay";
import { MatchHistoryCard } from "../src/features/matches/MatchHistoryCard";
import { simultaneousMateFrames } from "../test/fixtures/shogiKnockouts";
import { shogiRoundWithoutHumans } from "../test/fixtures/fourShogiFixtures";
import { standardSavedRound } from "../test/fixtures/standardShogiFixtures";
import { token } from "../test/fixtures/rooms";
import { AccountContext } from "../src/features/account/useAccount";
import { act, clock, flush, press, render, requests, wrap } from "./harness";

const standardShogiArchive = standardSavedRound();
const publicReplayCases = {
  "four-reversi": { detail: reversiArchives[1]!.detail, title: "四人リバーシ（オセロ）" },
  "four-shogi": { detail: shogiArchives[0]!.detail, title: "四人将棋" },
  reversi: { detail: reversiArchive.detail, title: "リバーシ（オセロ）" },
  shogi: { detail: standardShogiArchive.match, title: "将棋" },
  gomoku: { detail: gomokuArchive.detail, title: "五目並べ" },
  "four-gomoku": { detail: fourGomokuArchive.detail, title: "四人五目並べ" },
};

const replayPositions = {
  "four-reversi": { index: 37, label: "黒 パス" },
  "four-shogi": { index: 101, label: "西 退室" },
  reversi: { index: 60, label: "白 パス" },
  shogi: { index: 1, label: "1: ▲6八金" },
  gomoku: { index: 1, label: "1: 黒 A8" },
  "four-gomoku": { index: 1, label: "1: 黒 A1" },
};

test.each([
  [null, 3],
  ["", 3],
  ["0", 0],
  ["2", 2],
  ["02", 2],
  ["3", 3],
  ["4", 3],
  ["-1", 3],
  ["1.5", 3],
  ["abc", 3],
  ["1e0", 3],
  [" 1", 3],
  ["1\n", 3],
] as const)("4局面の初期添字を position=%p から決める", (position, index) => {
  expect(initialReplayIndex(position, 4)).toBe(index);
});

for (const game of gameIds) {
  test(`${game}の公開棋譜はURLで指定した局面から開く`, async () => {
    const match = { ...publicReplayCases[game].detail };
    Reflect.deleteProperty(match, "selfPlayerId");
    const { index, label } = replayPositions[game];
    const path = `/matches/${match.id}`;
    const fetch = spyOn(globalThis, "fetch").mockImplementation((async (input) => {
      const url = new URL(String(input), window.location.origin);
      if (url.pathname === `/api${path}`) return Response.json({ match });
      if (url.pathname === `/api${path}/replay`) {
        const cursor = Number(url.searchParams.get("cursor"));
        if (game === "shogi") return Response.json(standardShogiArchive.page(cursor));
        if (game === "four-shogi") {
          const fixture = shogiArchives[0]!;
          return Response.json({
            matchId: match.id,
            ...fixture.detail.replay,
            events: fixture.events.slice(cursor, cursor + 100),
            nextCursor: cursor + 100 < fixture.events.length ? cursor + 100 : null,
          });
        }
      }
      throw new Error(`Unexpected replay request: ${url}`);
    }) as typeof globalThis.fetch);
    const router = createMemoryRouter(
      [
        { path: "/", element: null },
        {
          path: "/matches/:matchId",
          loader: publicMatchReplayLoader,
          element: <MatchReplayPage />,
          hydrateFallbackElement: <p>棋譜を読み込んでいます…</p>,
        },
      ],
      { initialEntries: ["/"] },
    );
    try {
      const view = render(<RouterProvider router={router} />);
      const selectedLabel = () =>
        view.querySelector('button[aria-haspopup="listbox"]')?.textContent;
      const back = () => view.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ戻る"]')!;
      const next = () => view.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ進む"]')!;
      await act(() => router.navigate(`${path}?position=0`));
      expect(selectedLabel()).toBe("開始局面");
      expect(back().disabled).toBe(true);
      expect(next().disabled).toBe(false);

      await act(() => router.navigate(`${path}?position=${index}`));
      expect(selectedLabel()).toBe(label);
      const postLink = () =>
        [...view.querySelectorAll("a")].find((link) => link.textContent === "この局面で投稿する");
      expect(postLink()?.getAttribute("href")).toBe(
        `/games/${game}/posts?match=${match.id}&position=${index}`,
      );
      expect(back().disabled).toBe(false);
      expect(next().disabled).toBe(false);
      act(() => back().click());
      expect(selectedLabel()).not.toBe(label);
      expect(postLink()?.getAttribute("href")).toBe(
        `/games/${game}/posts?match=${match.id}&position=${index - 1}`,
      );
      expect(router.state.location.search).toBe(`?position=${index}`);

      for (const search of ["?position=99999", "?position=1e0", ""]) {
        await act(() => router.navigate(`${path}${search}`));
        expect(back().disabled).toBe(false);
        expect(next().disabled).toBe(true);
      }
    } finally {
      act(() => router.dispose());
      fetch.mockRestore();
    }
  });
}

for (const game of gameIds) {
  test(`${game}の公開棋譜はゲームを案内し、遊ぶリンクからロビーへ移動する`, async () => {
    const { detail, title } = publicReplayCases[game];
    const publicDetail = { ...detail };
    Reflect.deleteProperty(publicDetail, "selfPlayerId");
    const match = publicMatchDetailSchema.parse(publicDetail);
    const { name, lobbyPath } = gameCatalog[game];
    const router = createMemoryRouter(
      [
        {
          path: "/matches/:matchId",
          element: (
            <SavedMatchReplayView
              match={match}
              board={<div>盤面</div>}
              replay={{ frames: [{ label: "最終局面" }], index: 0, select: () => {} }}
              result={null}
              onRotate={() => {}}
            />
          ),
        },
        { path: lobbyPath, element: <h1>{name}のロビー</h1> },
      ],
      { initialEntries: [`/matches/${match.id}`] },
    );
    const view = render(<RouterProvider router={router} />);
    const banner = view.querySelector('main section[aria-label="このゲームを遊ぶ"]')!;
    expect(banner.querySelector("p")?.textContent).toBe(
      `${title}は登録なしで、ブラウザからすぐ遊べます。`,
    );
    const link = banner.querySelector("a")!;
    expect(link.textContent).toBe(`${name}を遊ぶ`);
    expect(link.getAttribute("href")).toBe(lobbyPath);
    act(() => link.click());
    await flush();
    expect(router.state.location.pathname).toBe(lobbyPath);
    expect(view.querySelector("h1")?.textContent).toBe(`${name}のロビー`);
    act(() => router.dispose());
  });
}

test("本人の棋譜には遊ぶ帯を出さず、ルーム情報からマイページへ戻れる", async () => {
  const match = fourReversiMatchDetailSchema.parse(reversiArchives[0]!.detail);
  const view = render(
    wrap(
      null,
      `/account/matches/${match.id}?position=1`,
    )(<FourReversiMatchReplayView match={match} initialPosition="1" />),
  );
  expect(view.querySelector('[aria-label="このゲームを遊ぶ"]')).toBeNull();
  expect(view.querySelector('[aria-label="棋譜の操作"] a')?.getAttribute("href")).toBe(
    `/games/four-reversi/posts?match=${match.id}&position=1`,
  );
  const roomTab = [...view.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (tab) => tab.textContent === "ルーム",
  )!;
  act(() => roomTab.click());
  await flush();
  expect(roomTab.getAttribute("aria-selected")).toBe("true");
  expect(view.querySelector('[role="tabpanel"] h1')?.textContent).toBe("ルーム情報");
  expect(view.querySelector('[role="tabpanel"] a[href="/account"]')?.textContent).toBe(
    "マイページへ戻る",
  );
});

test("PCの保存棋譜は結果・回転を盤面下の状況カードに置き、局面操作を分ける", () => {
  const matchMedia = spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      Object.assign(new window.EventTarget(), {
        matches: query === "(min-width: 1280px)",
      }) as MediaQueryList,
  );
  try {
    const match = fourReversiMatchDetailSchema.parse(reversiArchives[0].detail);
    const view = render(
      wrap()(<FourReversiMatchReplayView match={{ ...match, selfPlayerId: undefined }} />),
    );
    const info = view.querySelector('section[aria-label="ルーム"]')!;
    expect(info.querySelector("h1")?.textContent).toBe("ルーム情報");
    expect(info.textContent).toContain(`#${match.roomId}`);
    expect(info.querySelector('button[aria-label="表示・サウンド設定"]')).not.toBeNull();
    expect(info.querySelector('a[href="/games/four-reversi"]')?.textContent).toBe("ロビーへ戻る");
    const status = view.querySelector('[data-with-status="true"] [aria-label="対局状況"]')!;
    expect(status.querySelector('[aria-label="棋譜"]')).toBeNull();
    expect(
      view.querySelector('section[aria-label="盤面とプレイヤー"] > [aria-label="棋譜"]'),
    ).not.toBeNull();
    expect(status.querySelector('[aria-label="盤面を時計回りに90度回転"]')).not.toBeNull();
    expect(status.textContent).toContain("結果");
    expect(status.textContent).not.toContain("対局終了");
    expect(view.querySelectorAll('[aria-label="棋譜"]')).toHaveLength(1);
  } finally {
    matchMedia.mockRestore();
  }
});

test("固定棋譜5種を表示し、局面・回転操作は通信せず参加資格を維持する", async () => {
  sessionStorage.setItem("tetraboard:room:12345:membership", token);
  for (const fixture of reversiArchives) {
    const match = fourReversiMatchDetailSchema.parse(fixture.detail);
    const view = render(wrap()(<FourReversiMatchReplayView match={match} />));
    await flush();
    expect(view.textContent).toContain("棋譜閲覧中");
    const next = view.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ進む"]')!;
    expect(next.disabled).toBe(true);
    act(() => view.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ戻る"]')!.click());
    expect(next.disabled).toBe(false);
    const selectedLabel = view.querySelector('button[aria-haspopup="listbox"]')!.textContent;
    act(() =>
      view.querySelector<HTMLButtonElement>('[aria-label="盤面を時計回りに90度回転"]')!.click(),
    );
    expect(view.querySelector('button[aria-haspopup="listbox"]')!.textContent).toBe(selectedLabel);
    const squares = view.querySelectorAll<HTMLButtonElement>(
      '[aria-label="四人リバーシの盤面"] button',
    );
    expect(squares).toHaveLength(64);
    expect([...squares].every((b) => b.disabled)).toBe(true);
    expect(view.querySelector('a[href="/account"]')).not.toBeNull();
    expect(requests).toHaveLength(0);
  }
  for (const fixture of shogiArchives) {
    const match = fourShogiMatchDetailSchema.parse({
      ...fixture.detail,
      game: { drawProposals: [], ...fixture.detail.game },
    });
    const loaded = fetchFourShogiMatchReplay(match, new AbortController().signal);
    let cursor = 0;
    while (cursor < fixture.events.length) {
      requests.at(-1)!.respond({
        matchId: match.id,
        ...match.replay,
        events: fixture.events.slice(cursor, cursor + 100),
        nextCursor: cursor + 100 < fixture.events.length ? cursor + 100 : null,
      });
      cursor += 100;
      await flush();
    }
    const frames = await loaded,
      count = requests.length;
    const view = render(wrap()(<FourShogiMatchReplayView match={match} frames={frames} />));
    await flush();
    expect(view.querySelectorAll("[data-side]")).toHaveLength(4);
    expect(view.querySelector('[aria-label="棋譜を1つ進む"]')!.hasAttribute("disabled")).toBe(true);
    act(() => view.querySelector<HTMLButtonElement>('[aria-label="棋譜を1つ戻る"]')!.click());
    const selectedLabel = view.querySelector('button[aria-haspopup="listbox"]')!.textContent;
    act(() =>
      view.querySelector<HTMLButtonElement>('[aria-label="盤面を時計回りに90度回転"]')!.click(),
    );
    expect(view.querySelector('button[aria-haspopup="listbox"]')!.textContent).toBe(selectedLabel);
    expect(
      [...view.querySelectorAll<HTMLButtonElement>("[data-square]")].every((b) => b.disabled),
    ).toBe(true);
    expect(requests).toHaveLength(count);
    press(view, "結果");
    await flush();
    const result = document.querySelector('[aria-label="対局結果の詳細"]')!;
    expect(result.querySelectorAll("li")).toHaveLength(4);
    expect(result.querySelectorAll('[aria-label="撃破したプレイヤー"]')).toHaveLength(4);
    expect(requests).toHaveLength(count);
    const names = [...result.querySelectorAll("li")].map(
      (row) => row.querySelector("[data-player-id]")!.textContent,
    );
    expect([...names].sort()).toEqual(match.participants.map((p) => p.name).sort());
    act(() =>
      document
        .querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="閉じる"]')!
        .click(),
    );
    clock.advance(1000);
    await flush();
  }
  expect(sessionStorage.getItem("tetraboard:room:12345:membership")).toBe(token);
});

test("最後の人間の投了を再生し、保存済み棋譜に終局理由を表示する", async () => {
  const { playing, ended, event } = shogiRoundWithoutHumans();
  const round = ended.lastRound!;
  const match = fourShogiMatchDetailSchema.parse({
    ...shogiArchives[0]!.detail,
    settings: playing.settings,
    selfPlayerId: playing.players[0]!.id,
    participants: round.players.map((player, seat) => ({
      id: player.id,
      name: player.name,
      side: player.side,
      seat,
      ...(player.appearance?.kind === "cpu"
        ? { kind: "cpu", level: player.appearance.level }
        : { kind: "human", avatarUrl: null }),
    })),
    game: round.game,
    replay: {
      rulesVersion: 1,
      initial: {
        mode: "singles",
        players: round.game.players,
        threePlayerAttackProhibited: true,
      },
      eventCount: 1,
    },
  });
  const loaded = fetchFourShogiMatchReplay(match, new AbortController().signal);
  requests.at(-1)!.respond({
    matchId: match.id,
    ...match.replay,
    events: [{ index: 0, event }],
    nextCursor: null,
  });
  const frames = await loaded;
  expect(frames.map(({ game }) => game.status)).toEqual(["playing", "finished"]);
  expect(frames.at(-1)?.game).toEqual(round.game);
  const view = render(wrap()(<FourShogiMatchReplayView match={match} frames={frames} />));
  await flush();
  press(view, "結果");
  await flush();
  expect(document.querySelector('[aria-label="対局結果の詳細"]')?.textContent).toContain(
    "終局理由：人間のプレイヤーがいなくなったため",
  );
  expect(matchPostText(match, playing.players[0]!.id, "https://example.com/match")).toContain(
    "四人将棋で4位でした！",
  );
});

test("棋譜エラーは400・404の案内と503の再試行を分け、再試行をロックして成功へ戻る", async () => {
  const fixture = reversiArchives[0];
  for (const status of [400, 404, 503]) {
    const router = createMemoryRouter(
      [
        {
          path: "/account/matches/:matchId",
          loader: matchReplayLoader,
          element: <p>棋譜取得成功</p>,
          errorElement: <MatchReplayErrorPage />,
          hydrateFallbackElement: <p role="status">棋譜を読み込んでいます…</p>,
        },
      ],
      { initialEntries: [`/account/matches/${fixture.detail.id}`] },
    );
    const view = render(
      <AccountContext.Provider
        value={{
          user: null,
          loading: false,
          error: null,
          refresh: async () => {},
          update: () => {},
        }}
      >
        <RouterProvider router={router} />
      </AccountContext.Provider>,
    );
    expect(view.textContent).toContain("読み込んで");
    requests.at(-1)!.respond({}, status);
    await flush();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain(
      status === 400 ? "URL" : status === 404 ? "閲覧" : "取得",
    );
    expect(view.querySelector('a[href="/account"]')).not.toBeNull();
    if (status === 503) {
      const count = requests.length;
      press(view, "再試行");
      press(view, "再試行");
      expect(requests).toHaveLength(count + 1);
      expect(
        [...view.querySelectorAll("button")].find((b) => b.textContent === "再試行")!.disabled,
      ).toBe(true);
      requests.at(-1)!.respond({}, 503);
      await flush();
      expect(view.querySelector('[role="alert"]')).not.toBeNull();
      press(view, "再試行");
      requests.at(-1)!.respond({ match: fixture.detail });
      await flush();
      expect(view.textContent).toContain("棋譜取得成功");
    } else
      expect([...view.querySelectorAll("button")].some((b) => b.textContent === "再試行")).toBe(
        false,
      );
    act(() => router.dispose());
  }
});

for (const game of ["four-reversi", "four-shogi"] as const) {
  test(`${game}: 取得済みの現在の名前を棋譜カード・盤面カード・結果・撃破対象に表示する`, async () => {
    const frames = simultaneousMateFrames();
    const final = frames.at(-1)!.game;
    const match =
      game === "four-reversi"
        ? fourReversiMatchDetailSchema.parse(reversiArchives[0]!.detail)
        : fourShogiMatchDetailSchema.parse({
            ...shogiArchives[0]!.detail,
            settings: { ...shogiArchives[0]!.detail.settings, threePlayerAttackProhibited: false },
            selfPlayerId: final.players.south,
            game: final,
            participants: shogiArchives[0]!.detail.participants
              .map((player) => ({
                ...player,
                id: final.players[player.side as keyof typeof final.players],
                kind: "human",
                avatarUrl: null,
              }))
              .map(({ level: _level, ...player }) => player),
            replay: {
              ...shogiArchives[0]!.detail.replay,
              initial: {
                mode: "singles",
                players: final.players,
                threePlayerAttackProhibited: false,
              },
              eventCount: frames.length - 1,
            },
          });
    const originalNames = match.participants.filter((p) => p.kind === "human").map((p) => p.name);
    match.participants.forEach((player) => {
      if (player.kind === "human") player.name = `現在名${player.seat}`;
    });
    const summary = {
      id: match.id,
      game,
      mode: match.settings.mode,
      startedAtMs: match.startedAtMs,
      endedAtMs: match.endedAtMs,
      participants: match.participants,
      result: match.game.result,
    };
    const element = (
      <>
        <MatchHistoryCard match={matchSummarySchema.parse(summary)} to={`/matches/${match.id}`} />
        {"eliminations" in match ? (
          <FourReversiMatchReplayView match={match} />
        ) : (
          <FourShogiMatchReplayView match={match} frames={frames} />
        )}
      </>
    );
    const router = createMemoryRouter([{ path: "*", element }]);
    const view = render(<RouterProvider router={router} />);
    await flush();
    const card = view.querySelector("article")!;
    const playerNames = [...view.querySelectorAll('[data-testid="player-name"]')].map(
      (entry) => entry.textContent,
    );
    for (const player of match.participants) {
      expect(card.textContent).toContain(player.name);
      expect(playerNames.some((name) => name?.includes(player.name))).toBe(true);
    }
    press(view, "結果");
    await flush();
    const result = document.querySelector('[aria-label="対局結果の詳細"]')!;
    for (const player of match.participants) {
      const row = result.querySelector(`[data-player-id="${player.id}"]`)!;
      expect(row.textContent).toBe(player.name);
    }
    if (game === "four-shogi") {
      const targets = [
        ...result.querySelectorAll('[aria-label="撃破したプレイヤー"] [data-player-id]'),
      ];
      expect(targets).toHaveLength(2);
      for (const target of targets)
        expect(target.textContent).toBe(
          match.participants.find((p) => p.id === target.getAttribute("data-player-id"))!.name,
        );
    }
    for (const oldName of originalNames) {
      expect(card.textContent).not.toContain(oldName);
      expect(result.textContent).not.toContain(oldName);
    }
    expect(requests).toHaveLength(0);
    act(() => router.dispose());
  });
}
