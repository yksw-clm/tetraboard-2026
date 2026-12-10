import { expect, test } from "bun:test";
import {
  chatTextSchema,
  type ChatEntry,
  type Room,
  type RoomMembership,
} from "@tetraboard/protocol";
import type { FormEvent } from "react";
import { RoomChat } from "../src/features/room/RoomChat";
import { roomGreetings } from "../src/features/room/roomGreetings";
import { useRoomChat } from "../src/features/room/useRoomChat";
import { finishedShogiRound } from "../test/fixtures/fourShogiFixtures";
import { membership, playingRoom, waitingRoom } from "../test/fixtures/rooms";
import { act, render, rerender } from "./harness";

type Props = {
  room: Room;
  member?: RoomMembership | null;
  messages?: ChatEntry[];
  connected?: boolean;
  authenticated?: boolean;
  ready?: boolean;
  pendingStamp?: boolean;
  remoteError?: string | null;
  showChat?: boolean;
  send: (text: string) => boolean;
};
let currentChat: ReturnType<typeof useRoomChat>;
function Chat({
  room,
  member = membership,
  messages = [],
  connected = true,
  authenticated = true,
  ready = true,
  pendingStamp = false,
  remoteError = null,
  showChat = true,
  send,
}: Props) {
  const chat = useRoomChat({
    room,
    membership: member,
    messages,
    notifications: [],
    connected,
    remoteError,
    sendChat: send,
    clearRemoteError: () => {},
  });
  currentChat = chat;
  return (
    showChat && (
      <RoomChat
        chat={chat}
        visible
        session={{
          room,
          membership: member,
          chatMessages: messages,
          authenticated,
          connection: connected ? "接続済み" : "切断中",
          interactionReady: ready,
          pendingStamp,
        }}
      />
    )
  );
}
function button(view: HTMLElement, text: string) {
  return Array.from(view.querySelectorAll("button")).find((item) => item.textContent === text)!;
}

test("挨拶はチャットの送信規則を満たす", () => {
  for (const text of roomGreetings) expect(chatTextSchema.safeParse(text).success).toBe(true);
});

test("待機・対局・終局で挨拶を送り、同じ局では重複を防ぐ", () => {
  const sent: string[] = [];
  const send = (text: string) => {
    sent.push(text);
    return true;
  };
  const waiting = waitingRoom();
  const playing = playingRoom();
  const finished = finishedShogiRound().room;
  const view = render(<Chat room={waiting} send={send} />);
  expect(button(view, roomGreetings[1])).toBeUndefined();
  act(() => button(view, roomGreetings[0]).click());
  expect(sent).toEqual([roomGreetings[0]]);
  expect(button(view, roomGreetings[0]).disabled).toBe(true);
  const ack = (text: string): ChatEntry => ({
    id: crypto.randomUUID(),
    kind: "player",
    senderId: membership.playerId,
    senderName: "本人",
    text,
    sentAtMs: Date.now(),
  });
  rerender(view, <Chat room={playing} send={send} messages={[ack(roomGreetings[0])]} />);
  expect(button(view, roomGreetings[0]).disabled).toBe(true);
  const nextPlaying = { ...playing, roundId: crypto.randomUUID() };
  rerender(view, <Chat room={nextPlaying} send={send} messages={[ack(roomGreetings[0])]} />);
  expect(button(view, roomGreetings[0]).disabled).toBe(false);
  act(() => button(view, roomGreetings[0]).click());
  expect(sent).toEqual([roomGreetings[0], roomGreetings[0]]);
  rerender(view, <Chat room={finished} send={send} messages={[ack(roomGreetings[0])]} />);
  expect(button(view, roomGreetings[0])).toBeUndefined();
  act(() => button(view, roomGreetings[1]).click());
  expect(sent).toEqual([roomGreetings[0], roomGreetings[0], roomGreetings[1]]);
  expect(button(view, roomGreetings[1]).disabled).toBe(true);
  rerender(
    view,
    <Chat
      room={{ ...playing, roundId: crypto.randomUUID() }}
      send={send}
      messages={[ack(roomGreetings[1])]}
    />,
  );
  expect(button(view, roomGreetings[0]).disabled).toBe(false);
});

test("観戦、接続・認証・送信制限・スタンプ待機を反映する", () => {
  const room = waitingRoom();
  const send = () => true;
  const view = render(<Chat room={room} member={null} send={send} />);
  expect(button(view, roomGreetings[0])).toBeUndefined();
  for (const props of [
    { connected: false },
    { authenticated: false },
    { ready: false },
    { pendingStamp: true },
  ]) {
    rerender(view, <Chat room={room} send={send} {...props} />);
    expect(button(view, roomGreetings[0]).disabled).toBe(true);
  }
  rerender(view, <Chat room={room} send={send} />);
  act(() => currentChat.setInput("別の発言"));
  act(() => currentChat.handleSubmit({ preventDefault() {} } as FormEvent<HTMLFormElement>));
  expect(button(view, roomGreetings[0]).disabled).toBe(true);
});

test("挨拶と同じ下書きも受理後に保持し、送信できなければ再試行できる", () => {
  const room = waitingRoom();
  let succeeds = false;
  const send = () => succeeds;
  const view = render(<Chat room={room} send={send} />);
  act(() => currentChat.setInput(roomGreetings[0]));
  act(() => button(view, roomGreetings[0]).click());
  expect(button(view, roomGreetings[0]).disabled).toBe(false);
  succeeds = true;
  act(() => button(view, roomGreetings[0]).click());
  const message: ChatEntry = {
    id: crypto.randomUUID(),
    kind: "player",
    senderId: membership.playerId,
    senderName: "本人",
    text: roomGreetings[0],
    sentAtMs: Date.now(),
  };
  rerender(view, <Chat room={room} send={send} messages={[message]} />);
  expect(currentChat.input).toBe(roomGreetings[0]);
  expect(currentChat.pending).toBe(false);
});

test("挨拶のサーバーエラーは通常のチャットに表示し、自動再送しない", () => {
  const room = waitingRoom();
  const sent: string[] = [];
  const send = (text: string) => {
    sent.push(text);
    return true;
  };
  const view = render(<Chat room={room} send={send} />);
  act(() => button(view, roomGreetings[0]).click());
  rerender(view, <Chat room={room} send={send} remoteError="送信できません" />);
  expect(view.querySelector('[role="alert"]')?.textContent).toBe("送信できません");
  expect(currentChat.pending).toBe(false);
  expect(sent).toEqual([roomGreetings[0]]);
  expect(button(view, roomGreetings[0]).disabled).toBe(true);
});

test("チャットを再マウントしても送信済みの挨拶を保持する", () => {
  const room = waitingRoom();
  const sent: string[] = [];
  const send = (text: string) => {
    sent.push(text);
    return true;
  };
  const view = render(<Chat room={room} send={send} />);
  act(() => button(view, roomGreetings[0]).click());
  const message: ChatEntry = {
    id: crypto.randomUUID(),
    kind: "player",
    senderId: membership.playerId,
    senderName: "本人",
    text: roomGreetings[0],
    sentAtMs: Date.now(),
  };
  rerender(view, <Chat room={room} send={send} messages={[message]} showChat={false} />);
  expect(view.querySelector('[aria-label="チャット履歴"]')).toBeNull();
  rerender(view, <Chat room={room} send={send} messages={[message]} />);
  expect(button(view, roomGreetings[0]).disabled).toBe(true);
  act(() => button(view, roomGreetings[0]).click());
  expect(sent).toEqual([roomGreetings[0]]);
});
