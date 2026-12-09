import { env as bindings } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, test } from "vitest";
import {
  createRoomContract,
  fourReversiRoomSchema,
  type AvatarFrameTarget,
  joinRoomContract,
} from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/privacy";
import { shogiMatchStartKey, type ActiveShogiMatch } from "../src/adapters/record/shogiMatchStore";
import { roomStorageKey } from "../src/adapters/room/games/progressHelpers";
import { pendingMatchPrefix } from "../src/adapters/record/matchStore";
import { writeMatch } from "../src/flows/matchSave/snapshot";
import { humanFixtureRecord } from "./matchFixtures";
import { chatKey } from "../src/durableObjects/gameRoom/storageKeys";
import { accountFixture } from "./accountFixtures";
import { batchFrames, supporter } from "./avatarFrameFixtures";
import { connect, get, registerFourShogiRoomFixtures, request } from "./fourShogiRoomFixtures";
import { db, env, markDeleted, paymentFixtures, webRequest } from "./paymentFixtures";

paymentFixtures();
registerFourShogiRoomFixtures();

async function startWithSupporter() {
  const account = await supporter();
  const host = await accountFixture(true, account.id, bindings.APP_DB);
  const response = await webRequest(
    "/api/rooms",
    {
      method: "POST",
      headers: { ...host.headers, "X-Legal-Consent": legalVersion },
      body: JSON.stringify({ game: "four-shogi", quickPlay: false, mode: "singles" }),
    },
    { ...env, APP_DB: bindings.APP_DB },
  ).response;
  expect(response.status).toBe(201);
  const { room, membership } = createRoomContract.response.parse(await response.json());
  const memberships = [membership];
  for (let index = 1; index <= 3; index++) {
    const joined = await request(`/rooms/${room.id}/players`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: `対戦相手${index}` }),
    });
    expect(joined.status).toBe(200);
    memberships.push(joinRoomContract.response.parse(await joined.json()).membership);
  }
  const clients = await Promise.all(memberships.map(({ token }) => connect(room.id, token)));
  for (let index = 0; index < clients.length; index++) {
    clients[index]!.send({ type: "room.ready.set", ready: true });
    await clients[0]!.room(
      (room) => room.players.filter((player) => player.ready).length === index + 1,
    );
  }
  clients[0]!.send({ type: "room.game.start" });
  const playing = await clients[1]!.room((room) => room.status === "playing");
  if (playing.status !== "playing") throw new Error("Expected playing room");
  return { account, memberships, clients, room: playing };
}

function chatMessage(senderId: string, sentAtMs: number, text: string) {
  return {
    id: crypto.randomUUID(),
    kind: "player" as const,
    senderId,
    senderName: "登録名",
    sentAtMs,
    text,
  };
}

const gold = { avatarFrame: "gold" };

test("四人将棋で先に退室したサポーターの公開席を維持し、操作は拒む", async () => {
  const { room, account, clients, memberships } = await startWithSupporter();
  const { id, instanceId, roundId } = room;
  const { playerId, token } = memberships[0]!;
  const target = { source: "room", roomId: id, instanceId, playerId } as const;
  const stub = bindings.GAME_ROOM.getByName(id);
  const messages = await runInDurableObject(stub, (_, { storage }) => {
    const active = storage.kv.get<ActiveShogiMatch>(shogiMatchStartKey)!;
    // 同じ senderId の発言を局の開始時刻の両側に固定します。
    active.start.startedAtMs = Date.now() - 100;
    storage.kv.put(shogiMatchStartKey, active);
    const messages = [
      chatMessage(playerId, active.start.startedAtMs - 1, "前の発言"),
      chatMessage(playerId, active.start.startedAtMs + 1, "この局の発言"),
    ];
    storage.kv.put(chatKey, messages);
    return messages;
  });
  const chatTargets = messages.map(
    ({ id: messageId }) =>
      ({
        source: "room-chat",
        roomId: id,
        instanceId,
        matchId: roundId,
        phase: "playing",
        messageId,
      }) as const,
  );
  expect(await (await batchFrames([target])).json()).toEqual([gold]);
  expect(await (await batchFrames(chatTargets)).json()).toEqual([gold, gold]);

  const response = await request(`/rooms/${id}/leave`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok).toBe(true);
  const readingRoom = await get(id);
  expect(readingRoom.status).toBe("playing");
  expect(readingRoom.players.find((player) => player.id === playerId)).toMatchObject({
    name: "登録名",
  });
  const memberResponse = await request(`/rooms/${id}/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(memberResponse.status).toBe(401);
  const departedClient = await connect(id);
  departedClient.send({ type: "room.auth", token });
  expect(await departedClient.error()).toBe("unauthorized");
  const remaining = await Promise.all(
    memberships
      .slice(1)
      .map((member) =>
        request(`/rooms/${id}/me`, { headers: { Authorization: `Bearer ${member.token}` } }),
      ),
  );
  expect(remaining.map(({ status }) => status)).toEqual([200, 200, 200]);
  if (readingRoom.status !== "playing") throw new Error("Expected to continue");
  const actor = memberships.findIndex(
    (entry) => entry.playerId === readingRoom.game.players[readingRoom.game.turn],
  );
  clients[actor]!.send({
    type: "room.game.action",
    roundId,
    positionRevision: readingRoom.positionRevision,
    action: readingRoom.legalActions[0]!,
  });
  const moved = await clients[actor]!.room(
    (next) => next.positionRevision > readingRoom.positionRevision,
  );
  expect(moved.status).toBe("playing");

  const responseAfterLeave = await batchFrames([
    target,
    { ...target, instanceId: crypto.randomUUID() },
    { ...target, playerId: memberships[1]!.playerId },
  ]);
  expect(await responseAfterLeave.json()).toEqual([gold, {}, {}]);
  expect(await (await batchFrames(chatTargets)).json()).toEqual([{}, gold]);

  await markDeleted(account.id);
  expect(await (await batchFrames([target, ...chatTargets])).json()).toEqual([{}, {}, {}]);
});

test("直前局への発言照合は保存待ちと保存済みの両方で局の開区間と部屋世代を確認する", async () => {
  const account = await supporter();
  const response = await request("/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "現ホスト",
      game: "four-reversi",
      quickPlay: false,
      mode: "singles",
    }),
  });
  expect(response.status).toBe(201);
  const { room } = createRoomContract.response.parse(await response.json());
  const record = {
    ...humanFixtureRecord(account.id, 1),
    roomId: room.id,
    instanceId: room.instanceId,
  };
  const sender = record.participants[0]!;
  const messages = [
    chatMessage(sender.id, record.startedAtMs - 1000, "前々局"),
    chatMessage(sender.id, record.startedAtMs, "開始境界"),
    chatMessage(sender.id, record.startedAtMs + 1, "直前局"),
    chatMessage(sender.id, record.endedAtMs, "終了境界"),
    chatMessage(sender.id, record.endedAtMs + 1, "局不明"),
    chatMessage(crypto.randomUUID(), record.startedAtMs + 1, "別の送信者"),
  ];
  const stub = bindings.GAME_ROOM.getByName(room.id);
  await runInDurableObject(stub, (_, { storage }) => {
    const waiting = fourReversiRoomSchema.parse(storage.kv.get(roomStorageKey));
    storage.kv.put(
      roomStorageKey,
      fourReversiRoomSchema.parse({
        ...waiting,
        lastRound: {
          game: record.game,
          replay: record.replay,
          players: record.participants.map(({ id, name, color }) => ({ id, name, color })),
        },
      }),
    );
    storage.kv.put(pendingMatchPrefix + record.id, { record, retryAtMs: Date.now() + 60_000 });
    storage.kv.put(chatKey, messages);
  });
  const target = {
    source: "room-chat",
    instanceId: room.instanceId,
    roomId: room.id,
    matchId: record.id,
    phase: "finished",
    messageId: messages[2]!.id,
  } as const;
  const targets: AvatarFrameTarget[] = [
    ...messages.map(({ id: messageId }) => ({ ...target, messageId })),
    { ...target, instanceId: crypto.randomUUID() },
    { ...target, matchId: crypto.randomUUID() },
    { ...target, messageId: crypto.randomUUID() },
  ];
  const expected = [{}, {}, gold, {}, {}, {}, {}, {}, {}];
  expect(await (await batchFrames(targets)).json()).toEqual(expected);
  await writeMatch(db, record);
  await runInDurableObject(stub, (_, { storage }) =>
    storage.kv.delete(pendingMatchPrefix + record.id),
  );
  expect(await (await batchFrames(targets)).json()).toEqual(expected);

  await db
    .prepare("UPDATE matches SET record_json=json_remove(record_json, '$.startedAtMs') WHERE id=?")
    .bind(record.id)
    .run();
  expect(await (await batchFrames([target])).json()).toEqual([{}]);
});
