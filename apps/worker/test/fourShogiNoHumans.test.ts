import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, test, vi } from "vitest";
import { createInitialState, eliminateSide, finishWithoutHumans } from "@tetraboard/four-shogi";
import {
  createRoomContract,
  fourShogiAccountStatsSchema,
  fourShogiRoomSchema,
  getPublicMatchReplayContract,
  joinRoomContract,
  matchmakingQueues,
} from "@tetraboard/protocol";
import { readShogiMatchRecord } from "../src/adapters/record/shogiMatchStore";
import { accountFixture } from "./accountFixtures";
import { fixTestTime } from "./fixedTimeFixture";
import {
  connect,
  create,
  get,
  json,
  registerFourShogiRoomFixtures,
  request,
} from "./fourShogiRoomFixtures";
import { fixture, rooms, useMatchmakingFixtures } from "./matchmakingFixtures";
import { recordUsageEvents } from "./usageEventsRecorder";

registerFourShogiRoomFixtures();
useMatchmakingFixtures();

function leave(id: string, token: string) {
  return request(`/rooms/${id}/leave`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
}

async function readSavedMatch(
  roomId: string,
  roundId: string,
  clock: ReturnType<typeof fixTestTime>,
) {
  return vi.waitFor(async () => {
    clock.mockReturnValue(Date.now() + 1);
    await runInDurableObject(env.GAME_ROOM.getByName(roomId), async (instance) => {
      await instance.alarm();
      const runtime = Reflect.get(
        instance,
        "runtime",
      ) as import("../src/durableObjects/gameRoom/runtime").RoomRuntime;
      await runtime.jobs.shogiMatchJob.running;
    });
    const saved = await env.APP_DB.prepare("SELECT record_json FROM matches WHERE id=?")
      .bind(roundId)
      .first<{ record_json: string }>();
    expect(saved).not.toBeNull();
    return readShogiMatchRecord(saved!.record_json);
  });
}

test.each(["left", "disconnected"] as const)(
  "通常ルームの人間1人・CPU3人は最後の人間の脱落（%s）で終局し、閉鎖後も棋譜と順位を保存する",
  async (reason) => {
    const clock = fixTestTime();
    const usage = recordUsageEvents();
    const account = await accountFixture();
    const response = await request("/api/rooms", {
      method: "POST",
      headers: account.headers,
      body: JSON.stringify({ game: "four-shogi", mode: "singles", quickPlay: true }),
    });
    expect(response.status).toBe(201);
    const created = createRoomContract.response.parse(await response.json());
    const id = created.room.id;
    const host = await connect(id, created.membership.token);
    const observer = await connect(id);
    host.send({ type: "room.game.start" });
    const started = await observer.room((room) => room.status === "playing");
    if (started.status !== "playing") throw new Error("Expected playing");
    const human = started.players[0];
    expect(human.kind).toBe("human");
    expect(started.players.filter((player) => player.kind === "cpu")).toHaveLength(3);
    const stub = env.GAME_ROOM.getByName(id);
    if (reason === "left") {
      expect((await leave(id, created.membership.token)).status).toBe(204);
    } else {
      host.close();
      const disconnected = await observer.room(
        (room) => room.players[0].reconnectDeadline !== null,
      );
      const deadline = disconnected.players[0].reconnectDeadline!;
      clock.mockReturnValue(deadline - 1);
      expect((await get(id)).game?.eliminations).toEqual([]);
      clock.mockReturnValue(deadline);
      await stub.getRoom();
    }
    expect(await stub.getRoom()).toBeNull();
    const saved = await readSavedMatch(id, started.roundId, clock);
    expect(saved.game.result).toMatchObject({
      mode: "singles",
      reason: "no_humans",
      standings: [{ rank: 1 }, { rank: 1 }, { rank: 1 }, { side: human.side, rank: 4 }],
    });
    expect(saved.game.eliminations).toMatchObject([{ side: human.side, rank: 4, reason }]);
    expect(
      await env.APP_DB.prepare("SELECT account_id FROM account_match_history WHERE match_id=?")
        .bind(started.roundId)
        .first(),
    ).toEqual({ account_id: account.id });
    expect(
      usage.filter((event) => event.name === "match_ended" && event.matchId === started.roundId),
    ).toEqual([expect.objectContaining({ result: "completed", reason: "no_humans" })]);
    const replayResponse = await request(getPublicMatchReplayContract.pathFor(started.roundId));
    expect(replayResponse.status).toBe(200);
    const replay = getPublicMatchReplayContract.response.parse(await replayResponse.json());
    expect(replay.events.map(({ event }) => event)).toEqual([
      { type: "eliminate", side: human.side, reason },
    ]);
    if (!("threePlayerAttackProhibited" in replay.initial))
      throw new Error("Expected four-player replay");
    const elimination = eliminateSide(createInitialState(replay.initial), human.side, reason);
    if (!elimination.ok) throw new Error("Replay failed");
    const { repetitions: _index, ...reconstructed } = finishWithoutHumans(elimination.state);
    expect(reconstructed).toEqual(saved.game);
  },
);

test("人間2人の片方が脱落しても続き、最後の人間が脱落するとCPU2人が1位になる", async () => {
  const clock = fixTestTime();
  const created = await create();
  const { id } = created.room;
  const response = await request(`/rooms/${id}/players`, json({ name: "将棋ゲスト" }));
  expect(response.status).toBe(200);
  const guest = joinRoomContract.response.parse(await response.json()).membership;
  const host = await connect(id, created.membership.token);
  const participant = await connect(id, guest.token);
  for (const count of [1, 2]) {
    host.send({ type: "room.cpu.add", level: 1 });
    await host.room(
      (room) => room.players.filter((player) => player.kind === "cpu").length === count,
    );
  }
  host.send({ type: "room.ready.set", ready: true });
  participant.send({ type: "room.ready.set", ready: true });
  await host.room((room) => room.players.every((player) => player.ready));
  host.send({ type: "room.game.start" });
  const started = await host.room((room) => room.status === "playing");
  if (started.status !== "playing") throw new Error("Expected playing");
  expect((await leave(id, guest.token)).status).toBe(204);
  const continued = await get(id);
  expect(continued.status).toBe("playing");
  expect(continued.game?.eliminations).toMatchObject([{ side: started.players[1].side, rank: 4 }]);
  expect((await leave(id, created.membership.token)).status).toBe(204);
  const saved = await readSavedMatch(id, started.roundId, clock);
  expect(saved.game.result).toMatchObject({
    reason: "no_humans",
    standings: [
      { rank: 1 },
      { rank: 1 },
      { side: started.players[0].side, rank: 3 },
      { side: started.players[1].side, rank: 4 },
    ],
  });
});

test("CPU補充レート戦も即時終局し、人間の順位を戦績と認定に反映する", async () => {
  const now = Date.now();
  const clock = fixTestTime(now);
  const queue = env.MATCHMAKING_COORDINATOR.getByName(matchmakingQueues["four-shogi"].key);
  const [user] = await fixture(1, queue);
  clock.mockReturnValue(now + matchmakingQueues["four-shogi"].fillAfterMs);
  await runInDurableObject(queue, (instance) => instance.alarm());
  const { assignment } = await queue.status(user.account.id, user.controllerId);
  if (!assignment) throw new Error("Expected a rated CPU match");
  const id = assignment.roomId;
  rooms.add(id);
  await connect(id, assignment.membership.token);
  clock.mockReturnValue(Date.now() + matchmakingQueues["four-shogi"].countdownMs);
  const started = fourShogiRoomSchema.parse(await env.GAME_ROOM.getByName(id).getRoom());
  if (started.status !== "playing") throw new Error("Expected playing");
  expect(started.players.filter((player) => player.kind === "cpu")).toHaveLength(3);
  expect((await leave(id, assignment.membership.token)).status).toBe(204);
  const saved = await readSavedMatch(id, started.roundId, clock);
  expect(saved.game.result).toMatchObject({
    reason: "no_humans",
    standings: [{ rank: 1 }, { rank: 1 }, { rank: 1 }, { side: started.players[0].side, rank: 4 }],
  });
  expect(
    await env.APP_DB.prepare(
      "SELECT account_id, rated_games FROM skill_rating_changes WHERE game='four-shogi' AND match_id=?",
    )
      .bind(started.roundId)
      .first(),
  ).toEqual({ account_id: user.account.id, rated_games: 1 });
  const response = await request("/account/stats?game=four-shogi", {
    headers: user.account.headers,
  });
  expect(response.status).toBe(200);
  expect(fourShogiAccountStatsSchema.parse(await response.json()).singles).toMatchObject({
    total: 1,
    fourth: 1,
  });
});
