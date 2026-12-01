import { expect, test } from "bun:test";
import type { AccountProfile } from "@tetraboard/protocol";
import { gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AccountLayout } from "../src/features/account/AccountSession";
import { AccountContext } from "../src/features/account/useAccount";
import { GomokuLobbyPage } from "../src/features/lobby/GomokuLobbyPage";
import { LobbyView } from "../src/features/lobby/LobbyView";
import { ReversiLobbyPage } from "../src/features/lobby/ReversiLobbyPage";
import { useRoomEntry } from "../src/features/lobby/useRoomEntry";
import { act, enter, flush, press, render, renderHook, requests, rerender, wrap } from "./harness";
import { guestProfile } from "./guestAccountFixtures";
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

async function confirmCreationAccount(dialog: HTMLElement, button: string, user: AccountProfile) {
  const requestCount = requests.length;
  press(dialog, button);
  const session = requests.slice(requestCount).find(({ url }) => url === "/api/account/session");
  if (!session) throw new Error("Missing account session request");
  session.respond({ user });
  await flush();
  return requests.slice(requestCount);
}

async function submitCreation(dialog: HTMLElement, button: string, user: AccountProfile) {
  const submitted = await confirmCreationAccount(dialog, button, user);
  const creation = submitted.find(
    ({ url, init }) => url === "/api/rooms?snapshot=1" && init.method === "POST",
  );
  if (!creation) throw new Error("Missing room creation request");
  return creation;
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
    const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
    const defaultRoomName = `${profile.name}の部屋`;
    open(view, "公開ルームを作る");
    expect(roomNameField(dialog()).value).toBe(defaultRoomName);
    act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());

    open(view, "CPUと遊ぶ");
    await flush();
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
    expect(field.value).toBe(defaultRoomName);
    expect(dialog().textContent).toContain("1〜20文字（URLは使えません）");
    const creation = await submitCreation(dialog(), "CPUとの待機室へ", profile);
    expect(JSON.parse(String(creation.init.body))).toMatchObject({
      quickPlay: true,
      cpuLevel: 2,
      roomName: defaultRoomName,
    });
    expect(radio(2).disabled).toBe(true);
    creation.respond({ error: "internal_error" }, 500);
    await flush();
    expect(radio(2).checked).toBe(true);
    expect(radio(2).disabled).toBe(false);
    enter(field, "  誰でもどうぞ  ");
    act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
    open(view, "公開ルームを作る");
    await flush();
    expect(dialog().textContent).not.toContain("CPUレベル");
    const normalCreation = await submitCreation(dialog(), "ルームを作る", profile);
    const normalRequest = JSON.parse(String(normalCreation.init.body));
    expect(normalRequest.cpuLevel).toBeUndefined();
    expect(normalRequest.roomName).toBe("誰でもどうぞ");
    normalCreation.respond({ error: "internal_error" }, 500);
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

test("通常作成では初期値と入力した名前を検証し、エラーを欄の近くに表示する", async () => {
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
  const user = { ...profile, name: "tetra.jp" };
  const view = render(wrap(user)(<Probe />));
  open(view, "公開ルームを作る");
  await flush();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const field = roomNameField(dialog);
  expect(field.value).toBe("tetra.jpの部屋");
  expect(field.getAttribute("aria-invalid")).toBe("true");
  const requestCount = requests.length;
  press(dialog, "ルームを作る");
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
  expect(
    requests
      .slice(requestCount)
      .filter(({ url }) => url === "/api/account/session" || url === "/api/rooms?snapshot=1"),
  ).toHaveLength(0);

  const roomName = "👩‍🎨".repeat(20);
  enter(field, ` ${roomName} `);
  await flush();
  const creation = await submitCreation(dialog, "ルームを作る", user);
  expect(JSON.parse(String(creation.init.body))).toMatchObject({ roomName });
  creation.respond({ error: "internal_error" }, 500);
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
  expect(roomNameField(dialog()).value).toBe(`${profile.name}の部屋`);
  act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());

  await act(async () => {
    await router.navigate(gomoku);
  });
  open(view, "公開ルームを作る");
  expect(roomNameField(dialog()).value).toBe(`${profile.name}の部屋`);
  const creation = await submitCreation(dialog(), "ルームを作る", profile);
  expect(JSON.parse(String(creation.init.body))).toMatchObject({
    roomName: `${profile.name}の部屋`,
  });
  creation.respond({ error: "internal_error" }, 500);
  await flush();
});

test("アカウント確認後にゲストのプロフィール名を使い、空にしたルーム名は再表示しても送らない", async () => {
  const user = guestProfile("  ゲスト本人  ");
  const path = gameCatalog.gomoku.lobbyPath;
  const router = createMemoryRouter([{ path, element: <GomokuLobbyPage /> }], {
    initialEntries: [path],
  });
  const page = (loading: boolean) => (
    <AccountContext
      value={{
        user: loading ? null : user,
        loading,
        error: null,
        refresh: async () => {},
        update: () => {},
      }}
    >
      <RouterProvider router={router} />
    </AccountContext>
  );
  const view = render(page(true));
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  open(view, "公開ルームを作る");
  await flush();
  expect(roomNameField(dialog()).value).toBe("");
  rerender(view, page(false));
  expect(dialog().querySelector("#nickname")).toBeNull();
  expect(roomNameField(dialog()).value).toBe("ゲスト本人の部屋");

  enter(roomNameField(dialog()), "");
  act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
  open(view, "公開ルームを作る");
  expect(roomNameField(dialog()).value).toBe("");
  const creation = await submitCreation(dialog(), "ルームを作る", user);
  expect(JSON.parse(String(creation.init.body))).not.toHaveProperty("roomName");
  creation.respond({ error: "internal_error" }, 500);
  await flush();
});

async function openCreationWithAccount(user: AccountProfile | null) {
  const path = gameCatalog.gomoku.lobbyPath;
  const router = createMemoryRouter(
    [{ element: <AccountLayout />, children: [{ path, element: <GomokuLobbyPage /> }] }],
    { initialEntries: [path] },
  );
  const view = render(<RouterProvider router={router} />);
  requests.find(({ url }) => url === "/api/account/session")!.respond({ user });
  await flush();
  open(view, "公開ルームを作る");
  await flush();
  return document.querySelector<HTMLElement>('[role="dialog"]')!;
}

const switchedProfile = { ...profile, name: "別の名前", username: "another_user" };

for (const source of ["プロフィール", "ニックネーム", "空欄"] as const) {
  test(`${source}から作った未編集のルーム名がアカウント再確認後に変わったら、再送信を待つ`, async () => {
    const dialog = await openCreationWithAccount(source === "プロフィール" ? profile : null);
    if (source === "ニックネーム")
      enter(dialog.querySelector<HTMLInputElement>("#nickname")!, "ゲスト");
    const field = roomNameField(dialog);
    const displayedName = {
      プロフィール: `${profile.name}の部屋`,
      ニックネーム: "ゲストの部屋",
      空欄: "",
    };
    expect(field.value).toBe(displayedName[source]);

    const submitted = await confirmCreationAccount(dialog, "ルームを作る", switchedProfile);
    expect(
      submitted.filter(
        ({ url, init }) =>
          init.method === "POST" && (url.startsWith("/api/rooms") || url === "/api/account/guest"),
      ),
    ).toHaveLength(0);
    expect(dialog.textContent).not.toContain("別の操作でプロフィールが設定されました。");
    expect(dialog.querySelector('[aria-label="参加するアカウント"] strong')?.textContent).toBe(
      switchedProfile.name,
    );
    expect(field.value).toBe("別の名前の部屋");

    const creation = await submitCreation(dialog, "ルームを作る", switchedProfile);
    expect(JSON.parse(String(creation.init.body))).toMatchObject({ roomName: "別の名前の部屋" });
    creation.respond({ error: "internal_error" }, 500);
    await flush();
  });
}

test("アカウントが切り替わっても編集したルーム名で作成する", async () => {
  const dialog = await openCreationWithAccount(profile);
  enter(roomNameField(dialog), "招待用");
  const creation = await submitCreation(dialog, "ルームを作る", switchedProfile);
  expect(JSON.parse(String(creation.init.body))).toMatchObject({ roomName: "招待用" });
  creation.respond({ error: "internal_error" }, 500);
  await flush();
});
