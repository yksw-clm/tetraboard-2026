import { expect, test } from "bun:test";
import type { ChatEntry, FourShogiRoom } from "@tetraboard/protocol";
import type { FormEvent } from "react";
import { useRoomChat } from "../src/features/room/useRoomChat";
import { RoomChat } from "../src/features/room/RoomChat";
import { useFourShogiRoomReplay } from "../src/features/room/useFourShogiRoomReplay";
import { useRoundReplay } from "../src/features/room/useRoomReplay";
import { useBoardRotation } from "../src/features/room/useBoardRotation";
import {
  finishedShogiRound,
  initialShogiState,
  playingShogiRoom,
} from "../test/fixtures/fourShogiFixtures";
import { replayMatch } from "../test/fixtures/matchReplayFixtures";
import { membership, waitingRoom } from "../test/fixtures/rooms";
import { act, clock, flush, requests, renderHook, render, rerender } from "./harness";

test("チャットのアイコンは同名でも送信者IDで選び、画像なし・退室済みは仮アイコン", async () => {
  const images: HTMLImageElement[] = [];
  const NativeImage = window.Image;
  window.Image = class extends NativeImage {
    constructor(width?: number, height?: number) {
      super(width, height);
      images.push(this);
    }
  };
  try {
    const room = waitingRoom();
    const first = room.players[0]!;
    if (first.kind !== "human") throw new Error("Expected human");
    first.avatarUrl = "/api/avatars/chat-avatar.webp";
    const messages: ChatEntry[] = [
      {
        id: crypto.randomUUID(),
        kind: "player",
        senderId: first.id,
        senderName: "同じ名前",
        text: "画像あり",
        sentAtMs: Date.now(),
      },
      {
        id: crypto.randomUUID(),
        kind: "player",
        senderId: room.players[1]!.id,
        senderName: "同じ名前",
        text: "画像なし",
        sentAtMs: Date.now(),
      },
      {
        id: crypto.randomUUID(),
        kind: "player",
        senderId: crypto.randomUUID(),
        senderName: "退室済み",
        text: "退室前の発言",
        sentAtMs: Date.now(),
      },
      {
        id: crypto.randomUUID(),
        kind: "system",
        event: "left",
        text: "退室しました",
        sentAtMs: Date.now(),
      },
    ];
    function Chat({ currentRoom }: { currentRoom: typeof room }) {
      const chat = useRoomChat({
        room: currentRoom,
        membership,
        messages,
        notifications: [],
        connected: true,
        remoteError: null,
        sendChat: () => true,
        clearRemoteError: () => {},
      });
      return (
        <RoomChat
          chat={chat}
          visible
          session={{
            room: currentRoom,
            chatMessages: messages,
            membership,
            authenticated: true,
            connection: "接続済み",
            interactionReady: true,
            pendingStamp: false,
          }}
        />
      );
    }
    const view = render(<Chat currentRoom={room} />);
    expect(images.at(-1)!.src).toBe(new URL(first.avatarUrl!, window.location.href).href);
    Object.defineProperties(images.at(-1)!, {
      complete: { value: true },
      naturalWidth: { value: 34 },
    });
    act(() => images.at(-1)!.dispatchEvent(new Event("load")));
    await flush();
    const rows = view.querySelectorAll("li[data-message-id]");
    expect(rows[0]!.querySelector("img")!.getAttribute("src")).toBe(first.avatarUrl);
    expect(rows[1]!.querySelector("img")).toBeNull();
    expect(rows[2]!.querySelector("img")).toBeNull();
    expect(rows[1]!.querySelector('[data-slot="avatar-fallback"]')).not.toBeNull();
    expect(rows[2]!.querySelector('[data-slot="avatar-fallback"]')).not.toBeNull();
    expect(rows[3]!.querySelector('[data-slot="avatar-fallback"]')).toBeNull();
    rerender(
      view,
      <Chat
        currentRoom={{ ...room, players: room.players.filter((player) => player.id !== first.id) }}
      />,
    );
    expect(view.querySelector("img")).toBeNull();
  } finally {
    window.Image = NativeImage;
  }
});

test("退室後の発言は直前局で確認した発言にだけ金枠を表示する", async () => {
  const { room } = finishedShogiRound();
  const lastRound = room.lastRound!;
  const sender = lastRound.players[0]!;
  room.players = room.players.filter((player) => player.id !== sender.id);
  const messages = ["前々局", "開始境界", "直前局", "終了境界", "局不明"].map((text, index) => ({
    id: crypto.randomUUID(),
    kind: "player" as const,
    senderId: sender.id,
    senderName: sender.name,
    text,
    sentAtMs: 1000 + index * 100,
  }));
  function Chat({ instanceId }: { instanceId: string }) {
    const currentRoom = { ...room, instanceId };
    const chat = useRoomChat({
      room: currentRoom,
      membership: null,
      messages,
      notifications: [],
      connected: true,
      remoteError: null,
      sendChat: () => false,
      clearRemoteError: () => {},
    });
    return (
      <RoomChat
        chat={chat}
        visible
        session={{
          room: currentRoom,
          chatMessages: messages,
          membership: null,
          authenticated: false,
          connection: "接続済み",
          interactionReady: false,
          pendingStamp: false,
        }}
      />
    );
  }
  const view = render(<Chat instanceId={room.instanceId} />);
  clock.advance(0);
  const first = requests.find(({ url }) => url === "/api/avatar-frames")!;
  const batch = JSON.parse(String(first.init.body)) as { messageId?: string; source: string }[];
  const gold = { avatarFrame: "gold" };
  first.respond(
    batch.map((item) =>
      item.source === "result" || item.messageId === messages[2]!.id ? gold : {},
    ),
  );
  await flush();
  const framed = () =>
    [...view.querySelectorAll("li[data-message-id]")]
      .filter((row) => row.querySelector('[data-avatar-frame="gold"]'))
      .map((row) => row.getAttribute("data-message-id"));
  expect(framed()).toEqual([messages[2]!.id]);
  rerender(view, <Chat instanceId={crypto.randomUUID()} />);
  expect(framed()).toEqual([]);
  clock.advance(0);
  requests.at(-1)!.respond(batch.map(() => ({})));
  await flush();
  expect(framed()).toEqual([]);
});

test("続行中の退室通知で古い照合を破棄し、同じ部屋の局内発言だけに枠を戻す", async () => {
  const room = playingShogiRoom();
  const sender = room.players[0]!;
  const sent = ["対局前", "対局中"].map((text, index) => ({
    id: crypto.randomUUID(),
    kind: "player" as const,
    senderId: sender.id,
    senderName: sender.name,
    text,
    sentAtMs: room.clock.turnStartedAt + (index === 0 ? -1 : 1),
  }));
  const departure = {
    id: crypto.randomUUID(),
    kind: "system" as const,
    event: "left" as const,
    text: "退室しました",
    sentAtMs: room.clock.turnStartedAt + 2,
  };
  function Chat({ messages }: { messages: ChatEntry[] }) {
    const chat = useRoomChat({
      room,
      membership: null,
      messages,
      notifications: [],
      connected: true,
      remoteError: null,
      sendChat: () => false,
      clearRemoteError: () => {},
    });
    return (
      <RoomChat
        chat={chat}
        visible
        session={{
          room,
          chatMessages: messages,
          membership: null,
          authenticated: false,
          connection: "接続済み",
          interactionReady: false,
          pendingStamp: false,
        }}
      />
    );
  }
  const view = render(<Chat messages={sent} />);
  const gold = { avatarFrame: "gold" };
  const frames = () =>
    [...view.querySelectorAll("li[data-message-id]")]
      .filter((row) => row.querySelector('[data-avatar-frame="gold"]'))
      .map((row) => row.getAttribute("data-message-id"));
  clock.advance(0);
  requests[0]!.respond([gold, gold]);
  await flush();
  expect(frames()).toEqual(sent.map(({ id }) => id));
  clock.advance(45_000);

  rerender(view, <Chat messages={[...sent, departure]} />);
  expect(frames()).toEqual([]);
  clock.advance(0);
  expect(requests).toHaveLength(3);
  expect(requests[2]!.init.body).toEqual(requests[0]!.init.body);
  requests[1]!.respond([gold, gold]);
  requests[2]!.respond([{}, gold]);
  await flush();
  expect(frames()).toEqual([sent[1]!.id]);
});

test("チャットはタブ・resize相当の再描画で下書きを保持し、自己メッセージ確定だけで消す", () => {
  const sent: string[] = [],
    room = waitingRoom();
  const input = {
    room,
    membership,
    remoteError: null as string | null,
    sendChat: (text: string) => {
      sent.push(text);
      return true;
    },
    clearRemoteError: () => {},
    notifications: [] as ChatEntry[],
    messages: [] as ChatEntry[],
    connected: true,
  };
  const h = renderHook(useRoomChat, input);
  const event = { preventDefault() {} } as FormEvent<HTMLFormElement>;
  act(() => h.current.setInput("http://example.test"));
  act(() => h.current.handleSubmit(event));
  expect(sent).toHaveLength(0);
  expect(h.current.error).toContain("URL");
  act(() => h.current.setInput("  下書き  "));
  h.rerender({ ...input });
  expect(h.current.input).toBe("  下書き  ");
  act(() => {
    h.current.handleSubmit(event);
    h.current.handleSubmit(event);
  });
  expect(sent).toEqual(["下書き"]);
  expect(h.current.pending).toBe(true);
  expect(h.current.input).toBe("  下書き  ");
  h.rerender({ ...input, remoteError: "再試行" });
  expect(h.current.pending).toBe(false);
  expect(h.current.input).toBe("  下書き  ");
  h.rerender(input);
  act(() => h.current.handleSubmit(event));
  const message = {
    id: crypto.randomUUID(),
    kind: "player" as const,
    senderId: membership.playerId,
    senderName: "本人",
    text: "下書き",
    sentAtMs: Date.now(),
  };
  h.rerender({ ...input, messages: [message] });
  expect(h.current.input).toBe("");
  expect(h.current.pending).toBe(false);
});
function replayPage() {
  const { room, events } = finishedShogiRound(),
    initial = initialShogiState();
  return {
    instanceId: room.instanceId,
    roundId: room.lastRound!.roundId,
    rulesVersion: 1,
    initial: {
      mode: initial.mode,
      players: initial.players,
      threePlayerAttackProhibited: initial.threePlayerAttackProhibited,
    },
    eventCount: events.length,
    events,
    nextCursor: null,
  };
}
test("直前将棋棋譜は取得失敗の再試行・最終局面・局面選択・次局での破棄を処理", async () => {
  const room = finishedShogiRound().room;
  const h = renderHook(useFourShogiRoomReplay, room as FourShogiRoom);
  expect(h.current.loading).toBe(true);
  requests[0]!.respond({}, 503);
  await flush();
  expect(h.current.frames).toHaveLength(0);
  expect(h.current.error).not.toBeNull();
  act(() => h.current.retry());
  expect(h.current.retrying).toBe(true);
  expect(h.current.error).not.toBeNull();
  expect(requests[1]!.url).toBe(requests[0]!.url);
  requests[1]!.respond(replayPage());
  await flush();
  expect(h.current.index).toBe(4);
  expect(h.current.retrying).toBe(false);
  expect(h.current.frame?.game.status).toBe("finished");
  act(() => h.current.select(0));
  expect(h.current.frame?.label).toBe("開始局面");
  act(() => h.current.select(-1));
  expect(h.current.index).toBe(0);
  expect(requests).toHaveLength(2);
  h.rerender(playingShogiRoom());
  expect(h.current.frames).toHaveLength(0);
  expect(h.current.frame).toBeNull();
});
test("次局開始・unmountは棋譜GETをabortし、遅い取得結果を採用しない", async () => {
  const h = renderHook(useFourShogiRoomReplay, finishedShogiRound().room as FourShogiRoom);
  h.rerender(playingShogiRoom());
  expect(requests[0]!.init.signal?.aborted).toBe(true);
  requests[0]!.respond(replayPage());
  await flush();
  expect(h.current.frames).toHaveLength(0);
  h.rerender(finishedShogiRound().room);
  h.unmount();
  expect(requests[1]!.init.signal?.aborted).toBe(true);
  requests[1]!.respond(replayPage());
  await flush();
});
test("リバーシ直前棋譜は新しい局ごとに最終手へ戻り、回転状態は再描画で保持", () => {
  const match = replayMatch();
  const round = {
    game: match.game,
    players: match.participants.map((p) => ({ id: p.id, name: p.name, color: p.color })),
    replay: match.replay,
  };
  const h = renderHook(useRoundReplay, round);
  expect(h.current.index).toBe(h.current.frames.length - 1);
  act(() => h.current.select(0));
  expect(h.current.index).toBe(0);
  h.rerender({ ...round, replay: { ...round.replay, id: crypto.randomUUID() } });
  expect(h.current.index).toBe(h.current.frames.length - 1);
  const rotation = renderHook(useBoardRotation, undefined);
  act(() => rotation.current.rotate());
  rotation.rerender(undefined);
  expect(rotation.current.rotation).toBe(1);
  act(() => {
    rotation.current.rotate();
    rotation.current.rotate();
    rotation.current.rotate();
  });
  expect(rotation.current.rotation).toBe(0);
});
