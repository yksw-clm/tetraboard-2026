import { expect, test } from "bun:test";
import { clearRoomName, setRoomName } from "../src";
import { MemoryPorts, now, playing } from "./memoryPorts";

test("ルーム名を変えると時刻と配信を更新し、準備完了を維持する", () => {
  const memory = new MemoryPorts();
  memory.addGuest();
  const before = { ...memory.room!, publicUpdatedAtMs: now };
  for (const player of before.players) player.ready = true;
  memory.room = before;

  const outcome = memory.run((op) => setRoomName(op, "host-token", "誰でもどうぞ", now));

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
  expect(memory.run((op) => setRoomName(op, "host-token", "誰でもどうぞ", now + 1))).toEqual({
    value: { status: "unchanged" },
    effects: [],
  });
});

test("古い編集時刻のルーム名変更を保存・配信せずに拒否する", () => {
  const memory = new MemoryPorts();
  const before = { ...memory.room!, publicUpdatedAtMs: now, roomName: "最新の名前" };
  memory.room = before;

  expect(memory.run((op) => setRoomName(op, "host-token", null, now - 1))).toEqual({
    value: { status: "room_changed" },
    effects: [],
  });
  expect(memory.room).toEqual(before);
  expect(memory.calls).not.toContain("saveRoom");
});

test("参加者からの変更と対局中のホストからの変更を拒否する", () => {
  const memory = new MemoryPorts();
  memory.addGuest();
  const revision = memory.room!.publicUpdatedAtMs;
  expect(memory.run((op) => setRoomName(op, "guest-token", "参加者の入力", revision))).toEqual({
    value: { status: "forbidden" },
    effects: [],
  });
  memory.room = playing();
  expect(memory.run((op) => setRoomName(op, "host-token", "対局中の入力", revision))).toEqual({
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
