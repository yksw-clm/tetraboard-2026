import { expect, test } from "bun:test";
import {
  isRoomStall,
  roomStallMessage,
  summarizeFrames,
} from "../src/features/room/roomStallMonitor";

const sample = {
  game: "four-shogi",
  status: "playing",
  ownTurn: true,
  lastMessageMs: 3000,
} as const;
const script = {
  sourceURL: "https://private.example/assets/index-abc.js?token=secret#hash",
  sourceFunctionName: "fnName",
  invokerType: "event-listener",
  duration: 54000,
};

test("表示が続いた区間だけ5秒ちょうどから停止とする", () => {
  expect(isRoomStall(100, 5099, false)).toBe(false);
  expect(isRoomStall(100, 5100, false)).toBe(true);
  expect(isRoomStall(100, 57100, true)).toBe(false);
});

test("両端に重なるフレームを集計し最長フレーム内の最長スクリプトを選ぶ", () => {
  const frames = summarizeFrames(
    [
      { startTime: 0, duration: 1000 },
      { startTime: 500, duration: 1000, scripts: [{ ...script, duration: 800 }] },
      { startTime: 5000, duration: 54000, scripts: [{ ...script, duration: 10 }, script] },
      { startTime: 58000, duration: 60000 },
    ],
    1000,
    58000,
  );
  expect(frames).toEqual({ count: 2, total: 55000, top: script });
  expect(roomStallMessage(sample, 57000, frames)).toBe(
    "game=four-shogi gap=57s status=playing ownTurn=1 lastMsg=3s frames=2/55000ms top=index-abc.js:fnName:event-listener:54000ms",
  );
});

test("スクリプト情報の空欄を補い、改行と長さを制限する", () => {
  const message = (name: string) =>
    roomStallMessage(sample, 57000, {
      count: 1,
      total: 55000,
      top: { ...script, sourceFunctionName: name, invokerType: "" },
    });
  expect(message("")).toEndWith("top=index-abc.js:-:-:54000ms");
  const long = message("fn\n" + "a".repeat(300));
  expect(long).toHaveLength(200);
  expect(long).not.toContain("\n");
});

test("フレームがない場合と longtask の場合は top を付けない", () => {
  expect(roomStallMessage(sample, 5000, summarizeFrames([], 0, 5000))).toBe(
    "game=four-shogi gap=5s status=playing ownTurn=1 lastMsg=3s frames=0",
  );
  expect(
    roomStallMessage(sample, 5000, summarizeFrames([{ startTime: 10, duration: 60 }], 0, 5000)),
  ).toEndWith("frames=1/60ms");
});
