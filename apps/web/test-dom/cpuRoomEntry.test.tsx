import { expect, test } from "bun:test";
import { gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AccountContext } from "../src/features/account/useAccount";
import { GomokuLobbyPage } from "../src/features/lobby/GomokuLobbyPage";
import { LobbyView } from "../src/features/lobby/LobbyView";
import { ReversiLobbyPage } from "../src/features/lobby/ReversiLobbyPage";
import { useRoomEntry } from "../src/features/lobby/useRoomEntry";
import { act, enter, flush, press, render, renderHook, requests, rerender, wrap } from "./harness";
import { profile } from "../test/fixtures/account";

function open(view: HTMLElement, title: string) {
  const button = [...view.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === title,
  );
  if (!button) throw new Error(`Missing entry: ${title}`);
  act(() => button.click());
}

function roomNameField(dialog: HTMLElement) {
  return [...dialog.querySelectorAll("input")].find(
    (input) => input.labels?.[0]?.textContent === "ルーム名",
  )!;
}

for (const game of gameIds) {
  test(`${game}: CPUレベルはquick作成だけに表示・送信し、閉じる・失敗後も保持する`, async () => {
    function Probe() {
      const h = useRoomEntry(game);
      return (
        <LobbyView
          game={game}
          name={h.name}
          roomNameDraft={h.roomNameDraft}
          roomCode={h.roomCode}
          mode={h.mode}
          cpuLevel={h.cpuLevel}
          onCpuLevelChange={h.setCpuLevel}
          timeControl={h.timeControl}
          isSubmitting={h.isSubmitting}
          message={h.message}
          renderRooms={() => null}
          onNameChange={h.setName}
          onRoomCodeChange={h.setRoomCode}
          onModeChange={h.setMode}
          onTimeControlChange={h.setTimeControl}
          onClearMessage={h.clearMessage}
          onSubmitRoom={h.submitRoom}
        />
      );
    }
    const view = render(wrap(profile)(<Probe />));
    await flush();
    open(view, "CPUと遊ぶ");
    await flush();
    const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
    const radio = (level: number) =>
      dialog().querySelector<HTMLInputElement>(`input[name="cpu-level"][value="${level}"]`)!;
    expect(radio(1).checked).toBe(true);
    act(() => radio(2).click());
    await flush();
    expect(radio(2).checked).toBe(true);
    act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
    open(view, "CPUと遊ぶ");
    await flush();
    expect(radio(2).checked).toBe(true);
    const field = roomNameField(dialog());
    expect(field?.type).toBe("text");
    expect(field.labels?.[0]?.textContent).toBe("ルーム名");
    expect(dialog().textContent).toContain("1〜20文字（URLは使えません）");
    enter(field, "  誰でもどうぞ  ");
    await flush();
    press(dialog(), "CPUとの待機室へ");
    requests.at(-1)!.respond({ user: profile });
    await flush();
    const creation = requests.at(-1)!;
    expect(JSON.parse(String(creation.init.body))).toMatchObject({
      quickPlay: true,
      cpuLevel: 2,
      roomName: "誰でもどうぞ",
    });
    expect(radio(2).disabled).toBe(true);
    creation.respond({ error: "internal_error" }, 500);
    await flush();
    expect(radio(2).checked).toBe(true);
    expect(radio(2).disabled).toBe(false);
    act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
    open(view, "公開ルームを作る");
    await flush();
    expect(dialog().textContent).not.toContain("CPUレベル");
    press(dialog(), "ルームを作る");
    requests.at(-1)!.respond({ user: profile });
    await flush();
    const normalRequest = JSON.parse(String(requests.at(-1)!.init.body));
    expect(normalRequest.cpuLevel).toBeUndefined();
    expect(normalRequest.roomName).toBe("誰でもどうぞ");
    requests.at(-1)!.respond({ error: "internal_error" }, 500);
    await flush();
    rerender(view, null);
    const fresh = renderHook(() => useRoomEntry(game), undefined, wrap());
    expect(fresh.current.cpuLevel).toBe(1);
    fresh.unmount();
  });
  test(`${game}: OAuthから戻るとCPUレベルも復元し、旧下書きはLv1にする`, () => {
    for (const cpuLevel of [undefined, 2] as const) {
      const h = renderHook(
        () => useRoomEntry(game),
        undefined,
        wrap(null, {
          pathname: `/games/${game}`,
          state: {
            registrationReturn: {
              path: `/games/${game}`,
              createdAt: Date.now(),
              oauthStarted: true,
              entry: { intent: "quick", name: "下書き", roomCode: "", mode: "singles", cpuLevel },
            },
          },
        }),
      );
      expect(h.current.cpuLevel).toBe(cpuLevel ?? 1);
      h.unmount();
    }
  });
}

test("通常作成では名前のエラーを欄の近くに表示し、修正した名前だけを送信する", async () => {
  function Probe() {
    const entry = useRoomEntry("gomoku");
    return (
      <LobbyView
        game="gomoku"
        {...entry}
        renderRooms={() => null}
        onNameChange={entry.setName}
        onRoomCodeChange={entry.setRoomCode}
        onModeChange={entry.setMode}
        onCpuLevelChange={entry.setCpuLevel}
        onTimeControlChange={entry.setTimeControl}
        onClearMessage={entry.clearMessage}
        onSubmitRoom={entry.submitRoom}
      />
    );
  }
  const view = render(wrap(profile)(<Probe />));
  open(view, "公開ルームを作る");
  await flush();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const field = [...dialog.querySelectorAll("input")].find(
    (input) => input.labels?.[0]?.textContent === "ルーム名",
  )!;
  const requestCount = requests.length;
  for (const [name, message] of [
    ["あ".repeat(21), "20文字以内"],
    ["www.example.com", "URLは使えません"],
  ] as const) {
    enter(field, name);
    await flush();
    expect(dialog.textContent).toContain(message);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    press(dialog, "ルームを作る");
  }
  expect(requests).toHaveLength(requestCount);

  const roomName = "👩‍🎨".repeat(20);
  enter(field, ` ${roomName} `);
  await flush();
  press(dialog, "ルームを作る");
  requests.at(-1)!.respond({ user: profile });
  await flush();
  expect(JSON.parse(String(requests.at(-1)!.init.body))).toMatchObject({ roomName });
  requests.at(-1)!.respond({ error: "internal_error" }, 500);
  await flush();
});

test("作成ダイアログを閉じてもルーム名の下書きは残り、ゲームを切り替えると消える", async () => {
  const gomoku = gameCatalog.gomoku.lobbyPath;
  const reversi = gameCatalog.reversi.lobbyPath;
  const router = createMemoryRouter(
    [
      { path: gomoku, element: <GomokuLobbyPage /> },
      { path: reversi, element: <ReversiLobbyPage /> },
    ],
    { initialEntries: [gomoku] },
  );
  const view = render(
    <AccountContext
      value={{
        user: profile,
        loading: false,
        error: null,
        refresh: async () => {},
        update: () => {},
      }}
    >
      <RouterProvider router={router} />
    </AccountContext>,
  );
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  open(view, "公開ルームを作る");
  enter(roomNameField(dialog()), "  入力途中の名前  ");
  act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
  open(view, "公開ルームを作る");
  expect(roomNameField(dialog()).value).toBe("  入力途中の名前  ");
  act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());

  await act(async () => {
    await router.navigate(reversi);
  });
  open(view, "公開ルームを作る");
  expect(roomNameField(dialog()).value).toBe("");
  act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());

  await act(async () => {
    await router.navigate(gomoku);
  });
  open(view, "公開ルームを作る");
  expect(roomNameField(dialog()).value).toBe("");
});
