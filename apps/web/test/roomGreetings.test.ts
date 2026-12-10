import { expect, test } from "bun:test";
import { getRoomGreeting, roomGreetings } from "../src/features/room/roomGreetings";
import { finishedShogiRound } from "./fixtures/fourShogiFixtures";
import { replayMatch } from "./fixtures/matchReplayFixtures";
import { playerIds, playingRoom, waitingRoom } from "./fixtures/rooms";

test("初局前の記録を局に引き継ぎ、移動後は次局を区別する", () => {
  const waiting = waitingRoom();
  const playing = playingRoom();
  const initial = getRoomGreeting(waiting, new Set());
  expect(initial.text).toBe(roomGreetings[0]);
  const sent = new Set([initial.key]);
  const first = getRoomGreeting(playing, sent);
  expect(first.sent).toBe(true);
  expect(first.bindWaiting).toBe(true);
  expect(getRoomGreeting({ ...playing, instanceId: crypto.randomUUID() }, sent).sent).toBe(false);
  const bound = new Set([first.key]);
  expect(getRoomGreeting(playing, bound).sent).toBe(true);
  expect(getRoomGreeting({ ...playing, roundId: crypto.randomUUID() }, bound).sent).toBe(false);
});

test("終局の挨拶は将棋の局 ID・棋譜 ID・旧形式を部屋世代と組み合わせる", () => {
  const shogi = finishedShogiRound().room;
  const shogiGreeting = getRoomGreeting(shogi, new Set());
  expect(shogiGreeting.text).toBe(roomGreetings[1]);
  expect(shogiGreeting.key).toContain(shogi.lastRound!.roundId);
  const match = replayMatch();
  const room = waitingRoom();
  const lastRound = {
    game: match.game,
    players: match.participants.map(({ name, color }, index) => ({
      id: playerIds[index]!,
      name,
      color,
    })),
    replay: match.replay,
  };
  const finished = { ...room, lastRound };
  const greeting = getRoomGreeting(finished, new Set());
  expect(greeting.key).toContain(match.replay.id);
  expect(getRoomGreeting(finished, new Set([greeting.key])).sent).toBe(true);
  const legacy = { ...room, lastRound: { ...lastRound, replay: null } };
  const legacyGreeting = getRoomGreeting(legacy, new Set());
  expect(legacyGreeting.key).toContain("legacy");
  expect(
    getRoomGreeting({ ...legacy, instanceId: crypto.randomUUID() }, new Set([legacyGreeting.key]))
      .sent,
  ).toBe(false);
});
