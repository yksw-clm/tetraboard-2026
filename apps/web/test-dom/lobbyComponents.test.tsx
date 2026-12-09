import { expect, spyOn, test } from "bun:test";
import { LobbyRankings } from "../src/features/lobby/LobbyRankings";
import { LobbyView } from "../src/features/lobby/LobbyView";
import { RoomEntryDialog } from "../src/features/lobby/RoomEntryDialog";
import { useRoomInvitation } from "../src/features/room/useRoomInvitation";
import { gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { AccountContext } from "../src/features/account/useAccount";
import { profile } from "../test/fixtures/account";
import { waitingRoom } from "../test/fixtures/rooms";
import {
  act,
  clock,
  denyStorage,
  flush,
  press,
  mockMobileLobby,
  render,
  renderHook,
  rerender,
  requests,
  wrap,
} from "./harness";

const entries = Array.from({ length: 10 }, (_, i) => ({
  rank: i + 1,
  username: `player${i}`,
  name: `参加者${i}`,
  avatarUrl: null,
  value: 10 - i,
}));
const rankings = {
  singles: { first: entries, total: entries },
  doubles: { wins: entries, total: entries },
};
test("全6ロビーの作成導線はダイアログだけを開き、再訪時の作成意図を消費", async () => {
  function Location() {
    const location = useLocation();
    return <output>{JSON.stringify(location.state)}</output>;
  }
  for (const game of gameIds) {
    const props = {
      game,
      name: "",
      roomCode: "",
      mode: "singles" as const,
      timeControl: { mainTimeMs: 60000, byoyomiMs: 0 } as const,
      isSubmitting: null,
      message: null,
      renderRooms: () => null,
      onNameChange() {},
      onRoomCodeChange() {},
      onModeChange() {},
      onTimeControlChange() {},
      onClearMessage() {},
    };
    const view = render(
      wrap(null, {
        pathname: gameCatalog[game].lobbyPath,
        state: { roomEntryIntent: "create", preserved: true },
      })(
        <>
          <LobbyView {...props} />
          <Location />
        </>,
      ),
    );
    await flush();
    const preview = view.querySelector('main [data-testid="lobby-board-preview"]')!;
    expect(preview.tagName).toBe("IMG");
    expect(preview.getAttribute("src")).toEndWith(
      `/lobby/${game === "four-gomoku" ? "gomoku" : game}.webp`,
    );
    expect(preview.getAttribute("alt")).toBe("");
    expect(preview.getAttribute("aria-hidden")).toBe("true");
    const size = game === "four-shogi" || game === "shogi" ? "250" : "264";
    expect(preview.getAttribute("width")).toBe(size);
    expect(preview.getAttribute("height")).toBe(size);
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain("ルームを作る");
    expect(JSON.parse(view.querySelector("output")!.textContent!)).toEqual({ preserved: true });
    expect(requests.some((request) => request.init.method === "POST")).toBe(false);
    rerender(view, null);
  }
});
async function showVictoryRanking(view: HTMLElement) {
  act(() => view.querySelector<HTMLElement>('[role="tab"][data-key="victories"]')!.click());
  clock.advance(100);
  await flush();
  clock.advance(150);
  await flush();
}

test("両ゲームのランキングは上位3人・詳細10人・集計選択、失敗時保持・空一覧を表示", async () => {
  for (const game of ["four-reversi", "four-shogi"] as const) {
    const view = render(<LobbyRankings game={game} />);
    await showVictoryRanking(view);
    clock.advance(0);
    expect(requests.filter(({ url }) => url.includes("/rankings?")).at(-1)!.url).toBe(
      `/api/games/${game}/rankings?profilePreview=1${game === "four-shogi" ? "&includeKnockouts=1" : ""}`,
    );
    expect(view.textContent).toContain("読み込んで");
    const preview = view.querySelector('[role="status"]')!.parentElement!;
    expect(preview.querySelectorAll(':scope > [aria-hidden="true"]')).toHaveLength(3);
    requests
      .filter(({ url }) => url.includes("/rankings?"))
      .at(-1)!
      .respond(rankings);
    await flush();
    expect(preview.querySelectorAll("li")).toHaveLength(3);
    expect(preview.querySelector(".skeleton")).toBeNull();
    expect(view.textContent).toContain("シングルス");
    requests
      .filter(({ url }) => url.endsWith("/rankings/rating"))
      .at(-1)!
      .respond({ entries: [] });
    await flush();
    press(view, "もっと見る");
    await flush();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelectorAll("li")).toHaveLength(10);
    expect(dialog.textContent).toContain("CPU補充のレート戦も対象です。");
    expect(dialog.textContent).toContain("対戦相手にゲストがいても対象です。");
    act(() => dialog.querySelector<HTMLElement>('[role="tab"][id$="doubles"]')!.click());
    await flush();
    expect(dialog.textContent).toContain("勝利数");
    expect(dialog.textContent).toContain("対人戦のみ集計");
    expect(dialog.textContent).not.toContain("CPU補充のレート戦も対象です。");
    act(() => dialog.querySelector<HTMLElement>('[role="tab"][id$="total"]')!.click());
    await flush();
    expect(dialog.querySelector("h3")!.textContent).toBe("対局数");
    press(dialog, "更新");
    act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
    requests
      .filter(({ url }) => url.includes("/rankings?"))
      .at(-1)!
      .respond({}, 503);
    await flush();
    expect(view.querySelectorAll("li")).toHaveLength(3);
    expect(view.querySelector('[role="alert"]')).not.toBeNull();
    press(view, "再試行");
    requests
      .filter(({ url }) => url.includes("/rankings?"))
      .at(-1)!
      .respond({ singles: { first: [], total: [] }, doubles: { wins: [], total: [] } });
    await flush();
    expect(preview.textContent).toContain("対象者がいません");
    rerender(view, null);
  }
});

test.each([1, 2])(
  "初回失敗後もランキングのプレビュー内に再試行と%d件の結果を表示する",
  async (count) => {
    const view = render(<LobbyRankings game="four-shogi" />);
    await showVictoryRanking(view);
    const preview = view.querySelector('[role="status"]')!.parentElement!;
    clock.advance(0);
    requests
      .filter(({ url }) => url.includes("/rankings?"))
      .at(-1)!
      .respond({}, 503);
    await flush();
    expect(preview.querySelector('[role="alert"]')).not.toBeNull();
    expect(preview.querySelector(".skeleton")).toBeNull();
    press(preview, "再試行");
    requests
      .filter(({ url }) => url.includes("/rankings?"))
      .at(-1)!
      .respond({ ...rankings, singles: { ...rankings.singles, first: entries.slice(0, count) } });
    await flush();
    expect(preview.querySelectorAll("li")).toHaveLength(count);
    expect(preview.querySelector('[role="alert"]')).toBeNull();
  },
);

function lobbyProps(game: (typeof gameIds)[number]): React.ComponentProps<typeof LobbyView> {
  return {
    game,
    name: "",
    roomCode: "",
    mode: "singles" as const,
    timeControl: { mainTimeMs: 60000, byoyomiMs: 0 },
    isSubmitting: null,
    message: null,
    renderRooms: () => <section aria-label="公開部屋">公開部屋</section>,
    onNameChange() {},
    onRoomCodeChange() {},
    onModeChange() {},
    onTimeControlChange() {},
    onClearMessage() {},
  };
}

test("PCの共有ランキングURLは、公開ルーム・順位表・最近の対局・投稿・大会の配置と詳細ダイアログを維持する", async () => {
  const view = render(
    wrap(null, "/games/four-shogi?lobbyTab=rankings")(<LobbyView {...lobbyProps("four-shogi")} />),
  );
  clock.advance(0);
  requests.find((r) => r.url.includes("/rankings?profilePreview=1"))!.respond(rankings);
  await flush();
  const ranking = view.querySelector<HTMLElement>(
    'section[aria-labelledby="lobby-rankings-title"]',
  )!;
  const rooms = view.querySelector('section[aria-label="公開部屋"]')!;
  const recent = view.querySelector('section[aria-labelledby="recent-matches-title"]')!;
  const preview = view.querySelector('section[aria-labelledby="lobby-post-preview-title"]')!;
  const tournaments = view.querySelector(
    'section[aria-labelledby="tournament-list-four-shogi-title"]',
  )!;
  for (const [a, b] of [
    [rooms, ranking],
    [ranking, recent],
    [recent, preview],
    [preview, tournaments],
  ] as const) {
    expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  expect(view.querySelector('nav[aria-label="ゲームロビー"]')).toBeNull();
  press(ranking, "もっと見る");
  await flush();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.textContent).toContain("ランキング");
  expect(dialog.querySelector('[role="tab"][id$="doubles"]')).not.toBeNull();
});

test.each([...gameIds])(
  "%s のスマホロビーは対局から開き、4タブを同じゲームのURLで案内する",
  async (game) => {
    const media = mockMobileLobby();
    try {
      const path = gameCatalog[game].lobbyPath;
      const view = render(wrap(null, path)(<LobbyView {...lobbyProps(game)} />));
      const navigation = view.querySelector('nav[aria-label="ゲームロビー"]')!;
      const links = [...navigation.querySelectorAll("a")];
      expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
        ["対局", path],
        ["ランキング", path + "?lobbyTab=rankings"],
        ["投稿", path + "/posts"],
        ["大会", path + "?lobbyTab=tournaments"],
      ]);
      expect(navigation.querySelector('[aria-current="page"]')?.textContent).toBe("対局");
      expect(view.querySelector('section[aria-label="対局を始める"]')).not.toBeNull();
      expect(view.querySelector('section[aria-labelledby="lobby-post-preview-title"]')).toBeNull();
      expect(view.querySelector('section[aria-labelledby="recent-matches-title"]')).not.toBeNull();
      if (game === "four-gomoku") {
        await act(async () => {
          press(view, "遊び方");
          await import("../src/features/lobby/HowToPlayDialog");
        });
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
          "四人五目並べの遊び方",
        );
      }
    } finally {
      media.mockRestore();
    }
  },
);

test("スマホのランキングは既存の順位と切替・更新をすぐ使え、ロビー内の切替で再取得しない", async () => {
  const media = mockMobileLobby();
  const path = "/games/four-shogi";
  const router = createMemoryRouter(
    [{ path, element: <LobbyView {...lobbyProps("four-shogi")} /> }],
    { initialEntries: [path + "?fixture=1#fixture"] },
  );
  try {
    const view = render(
      <AccountContext
        value={{ user: null, loading: false, error: null, refresh: async () => {}, update() {} }}
      >
        <RouterProvider router={router} />
      </AccountContext>,
    );
    const nav = view.querySelector('nav[aria-label="ゲームロビー"]')!;
    const links = nav.querySelectorAll("a");
    clock.advance(0);
    const request = requests.find(
      ({ url }) => url === "/api/games/four-shogi/rankings?profilePreview=1&includeKnockouts=1",
    )!;
    request.respond(rankings);
    requests
      .find(({ url }) => url === "/api/games/four-shogi/rankings/rating")!
      .respond({ entries: [] });
    await flush();
    await act(async () => links[1]!.click());
    expect(router.state.location.search).toBe("?fixture=1&lobbyTab=rankings");
    expect(router.state.location.hash).toBe("#fixture");
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe("ランキング");
    expect(view.querySelector('section[aria-label="対局を始める"]')).toBeNull();
    expect(view.textContent).toContain("まだ認定を完了したプレイヤーがいません。");
    const tabs = () =>
      [...view.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => tab.textContent);
    expect(tabs()).toContain("撃破数");
    act(() => view.querySelector<HTMLElement>('[role="tab"][id$="doubles"]')!.click());
    await flush();
    expect(tabs()).not.toContain("レート");
    expect(view.querySelector('ol[aria-label="勝利数ランキング"]')?.children).toHaveLength(10);
    await act(async () => links[0]!.click());
    await act(async () => links[1]!.click());
    clock.advance(0);
    expect(requests.filter(({ url }) => url === request.url)).toHaveLength(1);
    expect(view.querySelector('ol[aria-label="勝利数ランキング"]')?.children).toHaveLength(10);
    press(view, "更新");
    expect(requests.filter(({ url }) => url === request.url)).toHaveLength(2);
  } finally {
    router.dispose();
    media.mockRestore();
  }
});

test("作成ダイアログは入力・送信ロック・取消を制御", async () => {
  let sent = 0,
    closed = 0;
  const props = {
    intent: "create" as const,
    name: "入力",
    roomCode: "12345",
    mode: "singles" as const,
    timeControl: { mainTimeMs: 60000, byoyomiMs: 0 } as const,
    busy: false,
    message: null,
    onTimeControlChange() {},
    onNameChange() {},
    onRoomCodeChange() {},
    onModeChange() {},
    onSubmit: () => sent++,
    onClose: () => closed++,
  };
  const view = render(wrap(profile)(<RoomEntryDialog {...props} />));
  await flush();
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
    "対局の棋譜・結果は公開されます。",
  );
  act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(sent).toBe(1);
  rerender(view, wrap(profile)(<RoomEntryDialog {...props} busy message="再試行してください" />));
  act(() => {
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    document.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click();
  });
  expect(sent).toBe(1);
  expect(closed).toBe(0);
  rerender(view, wrap(profile)(<RoomEntryDialog {...props} message="失敗" />));
  expect(document.querySelector('[role="alert"]')!.textContent).toBe("失敗");
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
  expect(closed).toBe(1);
  rerender(view, wrap()(<RoomEntryDialog {...props} />));
  expect(document.querySelector('[role="dialog"]')!.textContent).not.toContain(
    "CPUを含んだ対局は、戦績に反映されません",
  );
});

test("共有コピーは世代付きURLと連打防止、失敗時の案内、保存不可でも取消と焦点指定", async () => {
  const room = waitingRoom();
  room.players = room.players.slice(0, 1);
  let focused = 0,
    copied = 0,
    finish!: () => void;
  const failure = denyStorage();
  const write = spyOn(navigator.clipboard, "writeText").mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  try {
    const h = renderHook(
      () => useRoomInvitation(room, null, true, () => focused++),
      undefined,
      wrap(),
    );
    expect(h.current.dialog).toBe("join");
    act(() => h.current.close());
    clock.advance(16);
    expect(focused).toBe(1);
    act(() => h.current.openShare());
    act(() => {
      void h.current.copy(() => copied++);
      void h.current.copy(() => copied++);
    });
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]?.[0]).toContain(`invite=${room.instanceId}`);
    finish();
    await flush();
    expect(copied).toBe(1);
    write.mockRejectedValue(new Error("denied"));
    act(() => {
      void h.current.copy(() => copied++);
    });
    await flush();
    expect(h.current.dialog).toBe("share");
    expect(h.current.copyError).toContain("コピーできませんでした");
    act(() => h.current.close());
    expect(h.current.dialog).toBeNull();
    act(() => h.current.openJoin());
    expect(h.current.dialog).toBe("join");
  } finally {
    write.mockRestore();
    failure.mockRestore();
  }
});

test("公開ルームは実アバター・CPU・空席と総数を示し、3件から全件へ展開できる", async () => {
  const { LobbyList } = await import("../src/features/lobby/LobbyList");
  const requestedImages: HTMLImageElement[] = [];
  const NativeImage = window.Image;
  const descriptor = Object.getOwnPropertyDescriptor(window, "Image")!;
  Object.defineProperty(window, "Image", {
    configurable: true,
    value: function () {
      const image = new NativeImage();
      requestedImages.push(image);
      return image;
    },
  });
  try {
    const rooms = Array.from({ length: 25 }, (_, index) => ({
      id: String(12345 + index),
      instanceId: "11111111-1111-4111-8111-111111111111",
      game: "four-reversi" as const,
      mode: "singles" as const,
      timeControl: { mainTimeMs: 300000, byoyomiMs: 30000 } as const,
      status: "waiting" as const,
      hostName: `ホスト${index}`,
      hostAvatarUrl: null,
      humanCount: 1,
      cpuCount: 1,
      capacity: 4 as const,
      openSeats: 2,
      updatedAtMs: 1,
      participants: [
        {
          kind: "human" as const,
          avatarUrl: "/api/avatars/11111111-1111-4111-8111-111111111111",
          profileTarget: null,
        },
        { kind: "cpu" as const, level: 2 as const },
      ],
    }));
    const view = render(
      wrap()(
        <LobbyList
          game="four-reversi"
          rooms={rooms}
          totalCount={25}
          error={null}
          loading={false}
          isInitialLoading={false}
          onRefresh={() => {}}
          onJoin={() => {}}
          onWatch={() => {}}
        />,
      ),
    );
    await flush();
    const list = view.querySelector('ul[aria-label="公開ルーム一覧"]')!;
    expect(list.children).toHaveLength(3);
    const first = list.firstElementChild!;
    expect(first.querySelector('[role="group"]')!.getAttribute("aria-label")).toBe(
      "人間1人、CPU1人、空席2席",
    );
    expect(first.querySelectorAll('[data-testid="player-avatar"]')).toHaveLength(2);
    expect(
      requestedImages.some((image) =>
        image.src.endsWith("/api/avatars/11111111-1111-4111-8111-111111111111"),
      ),
    ).toBe(true);
    expect(first.textContent).toContain("ホスト0の部屋");
    expect(first.textContent).toContain("05:00 / 00:30");
    press(view, "すべてのルームを見る（25部屋）");
    expect(list.children).toHaveLength(25);
    list.parentElement!.scrollTop = 100;
    press(view, "シングルス");
    expect(list.children).toHaveLength(3);
    expect(list.parentElement!.scrollTop).toBe(0);
    press(view, "すべてのルームを見る（25部屋）");
    expect(
      [...view.querySelectorAll("button")].some((button) => button.textContent === "もっと見る"),
    ).toBe(false);
    press(view, "ルームを折りたたむ");
    expect(list.children).toHaveLength(3);
  } finally {
    Object.defineProperty(window, "Image", descriptor);
  }
});

test("公開ルームの空表示は、総合ロビーでは CPU に触れず、ゲームのロビーでは CPU と遊ぶ案内を出す", async () => {
  const { LobbyList } = await import("../src/features/lobby/LobbyList");
  const emptyText = (game?: "four-reversi") => {
    const view = render(
      wrap()(
        <LobbyList
          game={game}
          rooms={[]}
          error={null}
          loading={false}
          isInitialLoading={false}
          onRefresh={() => {}}
          onJoin={() => {}}
          onWatch={() => {}}
        />,
      ),
    );
    return view.textContent ?? "";
  };
  const general = emptyText();
  expect(general).toContain(
    "ルームを作って友達を招待するか、ゲーム一覧から各ゲームのロビーへ進めます。",
  );
  expect(general).not.toContain("CPU");
  expect(emptyText("four-reversi")).toContain("CPUと遊ぶか、ルームを作って友達を招待できます。");
});
