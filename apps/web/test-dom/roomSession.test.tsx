import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { applyAction, eliminateSide } from "@tetraboard/four-shogi";
import {
  applyAction as placeStone,
  eliminateColor,
  getLegalMoves,
  type Position,
} from "@tetraboard/four-reversi";
import { fourReversiRoomSchema } from "@tetraboard/protocol";
import { useRoomSession } from "../src/features/room/useRoomSession";
import FourReversiRoomDetail from "../src/features/room/FourReversiRoomDetail";
import { useFourShogiRoomSession } from "../src/features/room/useFourShogiRoomSession";
import {
  membership,
  now,
  playerIds,
  token,
  waitingRoom,
  playingRoom,
} from "../test/fixtures/rooms";
import {
  initialShogiState,
  playingShogiRoom,
  waitingShogiRoom,
} from "../test/fixtures/fourShogiFixtures";
import { saveRoomMembershipToken } from "../src/shared/roomMembership";
import { browserSettings } from "../src/shared/browserSettings";
import { preloadRecovery } from "../src/shared/preloadRecovery";
import * as settingsContentImport from "../src/shared/ui/importBrowserSettingsDialogContent";
import { act, clock, flush, press, render, renderHook, requests, wrap } from "./harness";
import { installSocket, Socket } from "./socket";
import type { Room } from "@tetraboard/protocol";

let restoreSocket: () => void;
beforeEach(() => {
  restoreSocket = installSocket();
});
afterEach(() => restoreSocket());

function options<T extends Room>(room: T) {
  saveRoomMembershipToken(room.id, token);
  return {
    initialRoom: room,
    initialMembership: membership,
    initialServerNowMs: now,
    initialPresence: { hostPlayerId: playerIds[0]!, connectedPlayerIds: playerIds },
  };
}
function connected(room: Room) {
  const socket = Socket.instances.at(-1)!;
  socket.open();
  socket.snapshot(room);
  socket.receive({ type: "room.authenticated", membership });
  return socket;
}
test("開始・準備・設定は認証とhost権限が必要で、同期的な連打を一度だけ送る", () => {
  const room = waitingRoom();
  room.players.forEach((p) => (p.ready = true));
  const h = renderHook(useRoomSession, options(room), wrap());
  act(() => h.current.handleStartClick());
  expect(Socket.instances[0]!.sent).toHaveLength(0);
  const socket = connected(room);
  expect(socket.sent[0]).toEqual({ type: "room.auth", token });
  act(() => {
    h.current.handleStartClick();
    h.current.handleStartClick();
  });
  expect(socket.sent.filter((m) => m.type === "room.game.start")).toHaveLength(1);
  socket.snapshot(room);
  expect(h.current.pendingGameAction?.type).toBe("start");
  socket.snapshot(playingRoom());
  expect(h.current.pendingGameAction).toBeNull();
  socket.snapshot(room);
  act(() => {
    h.current.changeMode("doubles");
    h.current.changeMode("singles");
  });
  expect(socket.sent.filter((m) => m.type === "room.mode.set")).toEqual([
    { type: "room.mode.set", mode: "doubles" },
  ]);
  expect(h.current.canManageSettings).toBe(false);
  expect(h.current.pendingSettingsCommand).toEqual({ type: "room.mode.set", mode: "doubles" });
  socket.snapshot({ ...room, settings: { ...room.settings, mode: "doubles" } });
  expect(h.current.canManageSettings).toBe(true);
  expect(h.current.pendingSettingsCommand).toBeNull();
  act(() => {
    h.current.handleReadyClick();
    h.current.handleReadyClick();
  });
  expect(socket.sent.filter((m) => m.type === "room.ready.set")).toHaveLength(1);
  socket.snapshot(room);
  expect(h.current.pendingReady).toBe(false);
  socket.snapshot({
    ...room,
    players: room.players.map((p, i) =>
      i === 0 && p.kind === "human" ? { ...p, ready: false } : p,
    ),
  });
  expect(h.current.pendingReady).toBeNull();
  socket.receive({ type: "room.authenticated", membership: { ...membership, role: "player" } });
  act(() => h.current.addCpu(2));
  expect(socket.sent.filter((m) => m.type === "room.cpu.add")).toHaveLength(0);
});

test("表示・サウンド設定の取得失敗をダイアログ内で案内し、閉じるとオンライン対局を続けられる", async () => {
  const load =
    Promise.withResolvers<
      Awaited<ReturnType<typeof settingsContentImport.importBrowserSettingsDialogContent>>
    >();
  const importSettings = spyOn(
    settingsContentImport,
    "importBrowserSettingsDialogContent",
  ).mockReturnValue(load.promise);
  const cachedSettings = spyOn(
    settingsContentImport,
    "getBrowserSettingsDialogContent",
  ).mockReturnValue(undefined);
  const reload = spyOn(preloadRecovery, "reload").mockImplementation(() => {});
  try {
    const room = playingRoom();
    const view = render(wrap()(<FourReversiRoomDetail {...options(room)} invited={false} />));
    const socket = connected(room);
    const board = view.querySelector('[aria-label="四人リバーシの盤面"]')!;
    act(() => view.querySelector<HTMLButtonElement>('[role="tab"][id$="-room"]')!.click());
    act(() => view.querySelector<HTMLButtonElement>('[aria-label="表示・サウンド設定"]')!.click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelector('[role="status"]')?.textContent).toContain(
      "設定を読み込んでいます",
    );

    await act(async () => load.reject(new TypeError("Missing settings chunk")));
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
      "設定を読み込めませんでした",
    );
    expect(view.querySelector('[aria-label="四人リバーシの盤面"]')).toBe(board);
    expect(socket.readyState).toBe(Socket.OPEN);
    expect(reload).not.toHaveBeenCalled();
    press(dialog, "再読み込み");
    expect(reload).toHaveBeenCalledTimes(1);
    act(() =>
      dialog.querySelector<HTMLButtonElement>('[data-slot="modal-close-trigger"]')!.click(),
    );
    act(() => view.querySelector<HTMLButtonElement>('[role="tab"][id$="-board"]')!.click());
    await flush();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const square = board.querySelector<HTMLButtonElement>('button[aria-label*="置けます"]')!;
    act(() => square.click());
    expect(socket.sent.at(-1)).toMatchObject({ type: "room.game.action", roundId: room.roundId });
  } finally {
    cachedSettings.mockRestore();
    importSettings.mockRestore();
    reload.mockRestore();
  }
});

test("四人リバーシは表示中の局面で着手し、手番外の脱落による更新と拒否を表示に反映する", async () => {
  act(() => browserSettings.update({ boardAnimationsEnabled: false }));
  const room = { ...playingRoom(), positionRevision: 4 };
  const view = render(wrap()(<FourReversiRoomDetail {...options(room)} invited={false} />));
  const socket = connected(room);
  const board = view.querySelector('[aria-label="四人リバーシの盤面"]')!;
  const square = ({ x, y }: Position) =>
    board.querySelector<HTMLButtonElement>(`button[aria-label^="${"ABCDEFGH"[x]}${y + 1}："]`)!;
  const position = getLegalMoves(room.game)[0]!;
  expect(square(position).disabled).toBe(false);
  act(() => square(position).click());
  expect(socket.sent.at(-1)).toEqual({
    type: "room.game.action",
    roundId: room.roundId,
    positionRevision: 4,
    action: { type: "placeStone", position },
  });
  expect(square(position).disabled).toBe(true);
  socket.snapshot(room);
  expect(square(position).disabled).toBe(true);
  const result = eliminateColor(room.game, "white");
  if (!result.ok || result.state.status !== "playing") throw new Error("Expected elimination");
  const eliminated = fourReversiRoomSchema.parse({
    ...room,
    game: result.state,
    positionRevision: 5,
  });
  socket.snapshot(eliminated);
  const nextPosition = getLegalMoves(result.state)[0]!;
  expect(square(nextPosition).disabled).toBe(false);
  act(() => square(nextPosition).click());
  expect(socket.sent.at(-1)).toMatchObject({ positionRevision: 5 });
  const moved = placeStone(result.state, { type: "placeStone", position: nextPosition });
  if (!moved.ok) throw new Error("Expected move");
  socket.receive({ type: "room.error", error: "stale_position" });
  socket.snapshot(fourReversiRoomSchema.parse({ ...room, game: moved.state, positionRevision: 6 }));
  await flush();
  expect(square(nextPosition).getAttribute("aria-label")).toContain("：黒、直前の手");
  expect(view.textContent).toContain("局面が更新されました。最新の局面で選び直してください。");
});

test("将棋の合法手・局ID・revision、未確定盤、3000ms境界、同局面保持と拒否を検証", () => {
  const state = initialShogiState(),
    room = playingShogiRoom(state);
  const h = renderHook(useFourShogiRoomSession, options(room), wrap());
  const socket = connected(room),
    action = room.legalActions[0]!;
  act(() =>
    expect(
      h.current.handleShogiAction({
        type: "movePiece",
        from: { x: 0, y: 0 },
        to: { x: 8, y: 8 },
        promote: false,
      }),
    ).toBe(false),
  );
  act(() => {
    expect(h.current.handleShogiAction(action)).toBe(true);
    expect(h.current.handleShogiAction(action)).toBe(false);
  });
  expect(socket.sent.at(-1)).toEqual({
    type: "room.game.action",
    action,
    roundId: room.roundId,
    positionRevision: 0,
  });
  expect(h.current.displayGame.board).not.toEqual(room.game.board);
  socket.snapshot(room);
  expect(h.current.pendingMove).not.toBeNull();
  clock.advance(2999);
  expect(h.current.moveNotice).toBeNull();
  clock.advance(1);
  expect(h.current.moveNotice).toBe("着手を送信中…");
  socket.receive({ type: "room.error", error: "invalid_move" });
  expect(h.current.pendingMove).toBeNull();
  expect(h.current.moveNotice).toBeNull();
  expect(h.current.displayGame).toEqual(room.game);
  act(() => h.current.handleShogiAction(action));
  const moved = applyAction(state, "south", action);
  if (!moved.ok) throw new Error("fixture");
  socket.snapshot(playingShogiRoom(moved.state, 1));
  expect(h.current.pendingMove).toBeNull();
  expect(h.current.displayGame.board).toEqual(moved.state.board);
});

test("将棋の提案は二重送信せず反映・局ID変更で解除、送信例外・切断も盤を戻す", () => {
  const room = playingShogiRoom();
  const h = renderHook(useFourShogiRoomSession, options(room), wrap());
  const socket = connected(room);
  act(() => {
    h.current.handleDrawProposalClick();
    h.current.handleDrawProposalClick();
  });
  expect(socket.sent.filter((m) => m.type === "room.game.draw.set")).toHaveLength(1);
  socket.snapshot(room);
  expect(h.current.pendingGameAction?.type).toBe("draw");
  socket.snapshot({ ...room, game: { ...room.game, drawProposals: ["south"] } });
  expect(h.current.pendingGameAction).toBeNull();
  socket.snapshot(room);
  act(() => h.current.handleShogiAction(room.legalActions[0]!));
  socket.snapshot({ ...room, roundId: "00000000-0000-4000-8000-000000000021" });
  expect(h.current.pendingMove).toBeNull();
  socket.failSend = true;
  act(() => expect(h.current.handleShogiAction(room.legalActions[0]!)).toBe(false));
  expect(h.current.pendingMove).toBeNull();
  expect(h.current.socketError).toContain("送信できません");
  socket.failSend = false;
  act(() => h.current.handleShogiAction(room.legalActions[0]!));
  act(() => socket.close());
  expect(h.current.pendingMove).toBeNull();
  clock.advance(3000);
  expect(h.current.moveNotice).toBeNull();
});

test("再接続はGET・本人確認を経由し、未使用の解析を要求せず、閉鎖で再試行を止める", async () => {
  const room = waitingShogiRoom();
  const h = renderHook(useFourShogiRoomSession, options(room), wrap());
  const socket = connected(room);
  expect(socket.url).not.toContain("formationAnalysis");
  act(() => socket.close());
  clock.advance(999);
  expect(requests).toHaveLength(0);
  clock.advance(1);
  expect(requests[0]!.url).not.toContain("formationAnalysis");
  requests[0]!.respond({
    room,
    presence: { hostPlayerId: playerIds[0], connectedPlayerIds: playerIds },
    serverNowMs: now,
    formationAnalysis: null,
  });
  await flush();
  requests[1]!.respond(membership);
  await flush();
  expect(Socket.instances[1]!.url).not.toContain("formationAnalysis");
  connected(room).receive({ type: "room.error", error: "not_found" });
  expect(h.current.unavailable).toContain("閉鎖");
  clock.advance(60000);
  expect(requests).toHaveLength(2);
});

test("認証不一致・異なる世代・不正メッセージを受け入れず、観戦は操作を送らない", () => {
  const room = waitingRoom();
  const h = renderHook(useRoomSession, options(room), wrap());
  const socket = connected(room);
  socket.receive({
    type: "room.authenticated",
    membership: { playerId: playerIds[1], role: "player" },
  });
  expect(h.current.authenticated).toBe(false);
  act(() => h.current.changeMode("doubles"));
  expect(socket.sent.filter((m) => m.type === "room.mode.set")).toHaveLength(0);
  socket.snapshot({ ...room, instanceId: "00000000-0000-4000-8000-000000000011" });
  expect(h.current.unavailable).toContain("閉鎖");
  h.unmount();
  const viewer = renderHook(
    useFourShogiRoomSession,
    { ...options(playingShogiRoom()), initialMembership: null },
    wrap(),
  );
  const v = Socket.instances.at(-1)!;
  v.open();
  v.snapshot(playingShogiRoom());
  act(() => {
    viewer.current.handleResignClick();
    viewer.current.handleDrawProposalClick();
  });
  expect(v.sent).toHaveLength(0);
  v.receive({ unexpected: true });
  expect(v.readyState).toBe(3);
});

test("投了pendingは他人の脱落では維持し、本人の脱落で解除する", () => {
  const state = initialShogiState(),
    room = playingShogiRoom(state);
  const h = renderHook(useFourShogiRoomSession, options(room), wrap());
  const socket = connected(room);
  act(() => {
    h.current.handleResignClick();
    h.current.handleResignClick();
  });
  expect(socket.sent.filter((m) => m.type === "room.game.resign")).toHaveLength(1);
  const other = eliminateSide(state, "west", "left");
  if (!other.ok) throw new Error("fixture");
  socket.snapshot(playingShogiRoom(other.state, 1));
  expect(h.current.pendingGameAction?.type).toBe("resign");
  const self = eliminateSide(other.state, "south", "resigned");
  if (!self.ok) throw new Error("fixture");
  socket.snapshot(playingShogiRoom(self.state, 2));
  expect(h.current.pendingGameAction).toBeNull();
  expect(h.current.canPlay).toBe(false);
});

test("時計は受信server時刻と経過時間を使い、チャット履歴の再送は通知を重複しない", () => {
  const room = playingRoom();
  const h = renderHook(useRoomSession, options(room), wrap());
  const socket = connected(room);
  clock.advance(250);
  expect(h.current.serverNowMs).toBe(now + 250);
  const entry = {
    id: crypto.randomUUID(),
    kind: "player",
    senderId: playerIds[1],
    senderName: "参加者2",
    text: "こんにちは",
    sentAtMs: now,
  };
  socket.receive({ type: "room.chat.snapshot", messages: [] });
  socket.receive({ type: "room.chat.snapshot", messages: [entry] });
  socket.receive({ type: "room.chat.snapshot", messages: [entry] });
  expect(h.current.chatMessages).toHaveLength(1);
  expect(h.current.chatNotifications).toHaveLength(1);
  act(() => expect(h.current.sendChat("返信")).toBe(true));
  expect(socket.sent.at(-1)).toEqual({ type: "room.chat.send", text: "返信" });
});

test("退会による接続終了で参加資格を消し、アカウントの再確認を通知する", async () => {
  const room = waitingRoom();
  const h = renderHook(useRoomSession, options(room), wrap());
  const socket = connected(room);
  let checks = 0;
  const listener = () => checks++;
  window.addEventListener("tetraboard-account-privacy-check", listener);
  try {
    act(() =>
      (socket.onclose as unknown as (e: { reason: string }) => void)({ reason: "Account deleted" }),
    );
    expect(h.current.membership).toBeNull();
    expect(sessionStorage.getItem(`tetraboard:room:${room.id}:membership`)).toBeNull();
    expect(checks).toBe(1);
  } finally {
    window.removeEventListener("tetraboard-account-privacy-check", listener);
  }
});
