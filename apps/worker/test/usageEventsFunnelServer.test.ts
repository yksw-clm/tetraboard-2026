import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, test } from "vitest";
import { origin } from "./accountFixtures";
import { AcceptedGameRequest } from "./acceptedGameRequest";
import { recordUsageEvents } from "./usageEventsRecorder";
import {
  createRoom,
  leaveRoom,
  registerGameRoomFixtures,
  startFourPlayerRoom,
} from "./gameRoomFixtures";

registerGameRoomFixtures();
const browserId = "01234567-89ab-4cde-8fab-0123456789ab";

test("ゲストを作ったときだけ、ブラウザIDとゲストのIDでゲスト作成を記録する", async () => {
  const events = recordUsageEvents();
  const response = await exports.default.fetch(
    new AcceptedGameRequest(`${origin}/api/account/guest`, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        "CF-Connecting-IP": crypto.randomUUID(),
        Cookie: `tetraboard-2026.analytics=${browserId}`,
      },
      body: JSON.stringify({ name: "ゲスト" }),
    }),
  );
  expect(response.status).toBe(201);
  const { username } = (await response.json()) as { username: string };
  const { id } = (await env.APP_DB.prepare('SELECT id FROM "user" WHERE username=?')
    .bind(username)
    .first<{ id: string }>())!;
  expect(events.filter((event) => event.name === "guest_created")).toEqual([
    { name: "guest_created", isTest: false, browserId, accountId: id },
  ]);
});

test("対局を始めずに閉じたルームを、待ち時間とCPUの数で1回だけ記録する", async () => {
  const events = recordUsageEvents();
  const created = await createRoom();
  expect((await leaveRoom(created.room.id, created.membership.token)).status).toBe(204);
  const closed = events.filter((event) => event.name === "room_closed_unstarted");
  expect(closed).toEqual([
    {
      name: "room_closed_unstarted",
      game: created.room.settings.game,
      isTest: false,
      roomInstanceId: created.room.instanceId,
      waitingMs: expect.any(Number),
      cpus: 0,
    },
  ]);
  expect(
    closed[0]!.name === "room_closed_unstarted" && closed[0]!.waitingMs,
  ).toBeGreaterThanOrEqual(0);
  await runInDurableObject(env.GAME_ROOM.getByName(created.room.id), (_, state) => {
    expect(state.storage.kv.get("analytics-waiting-room")).toBeUndefined();
  });
});

test("対局が始まったルームは、待ち始めの記録を消して未開始として数えない", async () => {
  const events = recordUsageEvents();
  const setup = await startFourPlayerRoom();
  await runInDurableObject(env.GAME_ROOM.getByName(setup.id), (_, state) => {
    expect(state.storage.kv.get("analytics-waiting-room")).toBeUndefined();
  });
  expect(events.filter((event) => event.name === "room_closed_unstarted")).toEqual([]);
});
