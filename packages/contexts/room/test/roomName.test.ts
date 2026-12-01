import { expect, test } from "bun:test";
import { clearRoomName, setRoomName } from "../src";
import { MemoryPorts, now, playing } from "./memoryPorts";

test("ルーム名を変えると時刻と配信を更新し、準備完了を維持する", () => {
  const memory = new MemoryPorts();
  memory.addGuest();
  const before = { ...memory.room!, publicUpdatedAtMs: now };
  for (const player of before.players) player.ready = true;
  memory.room = before;

  const outcome = memory.run((op) => setRoomName(op, "host-token", "誰でもどうぞ"));

  expect(memory.room).toEqual({
    ...before,
    roomName: "誰でもどうぞ",
    lastActivityAtMs: now,
    publicUpdatedAtMs: now + 1,
  });
  expect(outcome).toEqual({
    value: { status: "updated", room: memory.room },
    effects: [{ type: "broadcastRoom", room: memory.room }],
  });
  expect(memory.run((op) => setRoomName(op, "host-token", "誰でもどうぞ"))).toEqual({
    value: { status: "unchanged" },
    effects: [],
  });
});

test("参加者からの変更と対局中のホストからの変更を拒否する", () => {
  const memory = new MemoryPorts();
  memory.addGuest();
  expect(memory.run((op) => setRoomName(op, "guest-token", "参加者の入力"))).toEqual({
    value: { status: "forbidden" },
    effects: [],
  });
  memory.room = playing();
  expect(memory.run((op) => setRoomName(op, "host-token", "対局中の入力"))).toEqual({
    value: { status: "already_started" },
    effects: [],
  });
});

test("運営者は対局中でもルーム名だけを消して配信できる", () => {
  const memory = new MemoryPorts();
  const before = playing();
  memory.room = { ...before, roomName: "削除対象" };

  const outcome = memory.run(clearRoomName);

  expect(memory.room).toEqual({ ...before, lastActivityAtMs: now, publicUpdatedAtMs: now });
  expect(outcome).toEqual({
    value: { status: "updated", room: memory.room },
    effects: [{ type: "broadcastRoom", room: memory.room }],
  });
  expect(memory.run(clearRoomName)).toEqual({ value: { status: "unchanged" }, effects: [] });
});
