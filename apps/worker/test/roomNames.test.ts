import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { lobbyRoomCardsSchema } from "@tetraboard/protocol/general-lobby";
import { createRoomContract, type RoomSocketClientMessage } from "@tetraboard/protocol";
import worker from "../src/worker";
import { roomStorageKey } from "../src/adapters/room/games/progressHelpers";
import type { RoomRuntime } from "../src/durableObjects/gameRoom/runtime";
import { accountFixture, adminAccountFixture, origin } from "./accountFixtures";
import {
  boundaryJson,
  boundaryRequest,
  RoomBoundaryFixtures,
  type BoundarySocket,
} from "./roomBoundaryFixtures";
import { unusedRoomId } from "./unusedRoomId";

let fixtures: RoomBoundaryFixtures;
beforeEach(() => {
  fixtures = new RoomBoundaryFixtures();
});
afterEach(() => fixtures.dispose());

test.each(gameIds)("%s の通常作成とCPU付き作成でルーム名を受け付ける", async (game) => {
  for (const quickPlay of [false, true]) {
    const entry = await fixtures.create({
      name: "ホスト",
      game,
      ...(gameCatalog[game].hasModes ? { mode: "singles" } : {}),
      quickPlay,
      roomName: "  誰でもどうぞ  ",
    });
    expect(entry.room).not.toHaveProperty("roomName");
    const { room } = await fixtures.snapshot(entry.room.id);
    expect(room.roomName).toBe("誰でもどうぞ");
    expect(room.settings).not.toHaveProperty("roomName");
  }
});

const invalidNames = [
  "あ".repeat(21),
  "\n名前",
  "二\n行",
  "example.com",
  `a${"\u0301".repeat(256)}`,
];
test("作成は入力条件に違反する名前を拒否し、未指定は省略する", async () => {
  for (const roomName of [...invalidNames, "   "]) {
    const response = await boundaryRequest(
      "/rooms",
      boundaryJson({ name: "ホスト", game: "gomoku", quickPlay: false, roomName }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request" });
  }
  const { room } = await fixtures.create({ name: "ホスト", game: "gomoku", quickPlay: false });
  expect((await fixtures.snapshot(room.id)).room).not.toHaveProperty("roomName");
});

test("公開一覧は名前を明示的に要求したカードだけにルーム名を返す", async () => {
  const roomName = "公開のお誘い";
  const { room } = await fixtures.create({
    name: "ホスト",
    quickPlay: false,
    mode: "singles",
    roomName,
  });

  for (const path of [
    "/lobby/rooms?view=cards",
    "/lobby/rooms?view=cards&includeMatchKind=1&includeMatchSequence=1",
    "/lobby/rooms",
    "/rooms",
    "/rooms?profilePreview=1",
  ]) {
    await vi.waitFor(async () => {
      const response = await boundaryRequest(path);
      expect(response.status).toBe(200);
      const body = await response.json<{ rooms: { id: string }[] }>();
      const item = body.rooms.find(({ id }) => id === room.id);
      expect(item).toMatchObject({ id: room.id });
      expect(item).not.toHaveProperty("roomName");
    });
  }

  const requested = await boundaryRequest("/lobby/rooms?view=cards&includeRoomName=1");
  expect(requested.status).toBe(200);
  const page = lobbyRoomCardsSchema.parse(await requested.json());
  expect(page.rooms.find(({ id }) => id === room.id)).toMatchObject({ roomName });

  const stub = env.GAME_ROOM.getByName(room.id);
  for (const preview of [false, true]) {
    const metadata = await stub.getPublicMetadata(preview);
    expect(metadata).toMatchObject({ id: room.id });
    expect(metadata).not.toHaveProperty("roomName");
  }

  for (const query of ["?includeRoomName=1", "?view=cards&includeRoomName=0"])
    expect((await boundaryRequest(`/lobby/rooms${query}`)).status).toBe(400);
});

async function expectListed(roomId: string, roomName: string | undefined, status?: string) {
  for (const filter of ["", "&game=gomoku"]) {
    await vi.waitFor(async () => {
      const response = await boundaryRequest(`/lobby/rooms?view=cards&includeRoomName=1${filter}`);
      expect(response.status).toBe(200);
      const page = lobbyRoomCardsSchema.parse(await response.json());
      const card = page.rooms.find((room) => room.id === roomId);
      expect(card).toBeDefined();
      expect(card?.roomName).toBe(roomName);
      if (status) expect(card?.status).toBe(status);
    });
  }
}

async function readyPlayers(host: BoundarySocket, guest: BoundarySocket) {
  host.send({ type: "room.ready.set", ready: true });
  await host.waitFor("room.snapshot", ({ room }) => room.players[0]?.ready === true);
  guest.send({ type: "room.ready.set", ready: true });
  return host.waitFor("room.snapshot", ({ room }) => room.players.every((player) => player.ready));
}

test("待機中はホストの名前変更と削除を準備完了のまま配信・索引に反映する", async () => {
  const entry = await fixtures.create({
    game: "gomoku",
    name: "ホスト",
    quickPlay: false,
    roomName: "募集します",
  });
  const { id } = entry.room;
  await expectListed(id, "募集します");
  const host = await fixtures.connect(entry);
  const guest = await fixtures.connect(await fixtures.join(id, "相手"));
  const { room: waiting } = await readyPlayers(host, guest);
  const command = {
    type: "room.name.set",
    expectedPublicUpdatedAtMs: waiting.publicUpdatedAtMs,
  } as const;

  guest.send({ ...command, roomName: null });
  expect((await guest.waitFor("room.error")).error).toBe("forbidden");
  for (const roomName of invalidNames) {
    host.send({ ...command, roomName });
    expect((await host.waitFor("room.error")).error).toBe("invalid_request");
  }

  const roomName = "👨‍👩‍👧‍👦".repeat(20);
  host.send({ ...command, roomName: `  ${roomName} ` });
  const renamed = await guest.waitFor("room.snapshot", ({ room }) => room.roomName === roomName);
  expect(renamed.room.players.map((player) => player.ready)).toEqual([true, true]);
  await expectListed(id, roomName);

  host.send({
    ...command,
    roomName: null,
    expectedPublicUpdatedAtMs: renamed.room.publicUpdatedAtMs,
  });
  const cleared = await guest.waitFor("room.snapshot", ({ room }) => room.roomName === undefined);
  expect(cleared.room.players.map((player) => player.ready)).toEqual([true, true]);
  await expectListed(id, undefined);
});

test("設定と名前は1通で適用し、設定が無効なら名前も反映しない", async () => {
  const entry = await fixtures.create({
    game: "gomoku",
    name: "ホスト",
    quickPlay: false,
    roomName: "元の名前",
  });
  const host = await fixtures.connect(entry);
  host.send({ type: "room.ready.set", ready: true });
  const { room: before } = await host.waitFor(
    "room.snapshot",
    ({ room }) => room.players[0]?.ready === true,
  );
  const command = {
    type: "room.settings.apply",
    expectedPublicUpdatedAtMs: before.publicUpdatedAtMs,
    timeControl: { mainTimeMs: 60_000, byoyomiMs: 0 },
    forbiddenRules: false,
    cpus: [],
    roomName: "新しい名前",
  } satisfies RoomSocketClientMessage;

  host.send({ ...command, mode: "doubles" });
  expect((await host.waitFor("room.error")).error).toBe("invalid_request");
  expect((await fixtures.snapshot(before.id)).room).toEqual(before);

  host.send(command);
  const { room: after } = await host.waitFor(
    "room.snapshot",
    ({ room }) => room.publicUpdatedAtMs > before.publicUpdatedAtMs,
  );
  expect(after.roomName).toBe(command.roomName);
  expect(after.settings).toMatchObject({
    timeControl: command.timeControl,
    forbiddenRules: command.forbiddenRules,
  });
  expect(after.players[0]?.ready).toBe(false);
  expect((await fixtures.snapshot(before.id)).room).toEqual(after);
});

test("古い編集時刻の名前変更は room_changed で拒否し、最新の名前を返す", async () => {
  const entry = await fixtures.create({
    game: "gomoku",
    name: "ホスト",
    quickPlay: false,
    roomName: "元の名前",
  });
  const host = await fixtures.connect(entry);
  const { room: before } = await fixtures.snapshot(entry.room.id);
  const command = {
    type: "room.name.set",
    expectedPublicUpdatedAtMs: before.publicUpdatedAtMs,
  } as const;
  host.send({ ...command, roomName: "新しい名前" });
  const { room: renamed } = await host.waitFor(
    "room.snapshot",
    ({ room }) => room.roomName === "新しい名前",
  );

  host.send({ ...command, roomName: null });
  expect((await host.waitFor("room.error")).error).toBe("room_changed");
  expect((await host.waitFor("room.snapshot")).room).toEqual(renamed);
  expect((await fixtures.snapshot(entry.room.id)).room).toEqual(renamed);
});

async function startNamedCpuRoom(roomName: string, cookie?: string) {
  const entry = await fixtures.create(
    { game: "gomoku", quickPlay: true, roomName, ...(cookie ? {} : { name: "ホスト" }) },
    cookie,
  );
  const host = await fixtures.open(entry.room.id);
  host.send({ type: "room.auth", token: entry.membership.token });
  expect((await host.waitFor("room.authenticated")).membership).toMatchObject({
    playerId: entry.membership.playerId,
    role: "host",
  });
  host.send({ type: "room.game.start" });
  const { room } = await host.waitFor("room.snapshot", ({ room }) => room.status === "playing");
  if (room.status !== "playing") throw new Error("Expected playing room");
  expect(room.roomName).toBe(roomName);
  return { entry, host, roundId: room.roundId, publicUpdatedAtMs: room.publicUpdatedAtMs };
}

async function saveNamedCpuMatch(roomName: string, cookie?: string) {
  const { entry, roundId } = await startNamedCpuRoom(roomName, cookie);
  await fixtures.leave(entry);
  await runInDurableObject(env.GAME_ROOM.getByName(entry.room.id), async (instance) => {
    const runtime: RoomRuntime = Reflect.get(instance, "runtime");
    await runtime.jobs.matchJob.running;
  });
  return roundId;
}

test("対局中のルーム名変更を already_started で拒否する", async () => {
  const { host, publicUpdatedAtMs } = await startNamedCpuRoom("対局しています");
  host.send({
    type: "room.name.set",
    roomName: "対局中の変更",
    expectedPublicUpdatedAtMs: publicUpdatedAtMs,
  });
  expect((await host.waitFor("room.error")).error).toBe("already_started");
});

test("終局後の再戦待機にルーム名を引き継ぐ", async () => {
  const roomName = "再戦もどうぞ";
  const entry = await fixtures.create({
    game: "gomoku",
    name: "ホスト",
    quickPlay: false,
    roomName,
  });
  const host = await fixtures.connect(entry);
  const opponent = await fixtures.join(entry.room.id, "相手");
  const guest = await fixtures.connect(opponent);
  await readyPlayers(host, guest);
  host.send({ type: "room.game.start" });
  await host.waitFor("room.snapshot", ({ room }) => room.status === "playing");

  await fixtures.leave(opponent);

  const { room } = await host.waitFor(
    "room.snapshot",
    ({ room }) => room.status === "waiting" && room.lastRound !== null,
  );
  expect(room.roomName).toBe(roomName);
});

test("名前付きルームの棋譜 record_json にルーム名を保存しない", async () => {
  const roomName = "棋譜に載せない募集名";
  const roundId = await saveNamedCpuMatch(roomName);

  const record = await env.APP_DB.prepare("SELECT record_json FROM matches WHERE id=?")
    .bind(roundId)
    .first<{ record_json: string }>();
  expect(record).not.toBeNull();
  expect(record!.record_json).not.toContain("roomName");
  expect(record!.record_json).not.toContain(roomName);
});

test("名前付きルームの本人対局履歴にルーム名を返さない", async () => {
  const account = await accountFixture();
  const roomName = "履歴に載せない募集名";
  const roundId = await saveNamedCpuMatch(roomName, account.cookie);

  const history = await boundaryRequest("/account/matches?game=gomoku", {
    headers: account.headers,
  });
  expect(history.status).toBe(200);
  const body = await history.text();
  expect(body).toContain(roundId);
  expect(body).not.toContain("roomName");
  expect(body).not.toContain(roomName);
});

function readIndexName(roomId: string) {
  return env.APP_DB.prepare("SELECT closed, room_name FROM room_index WHERE room_id=?")
    .bind(roomId)
    .first<{ closed: number; room_name: string | null }>();
}

test("管理 API は本人と操作元を照合し、対局中の名前を状態と索引から消して旧版で読めるようにする", async () => {
  const admin = await adminAccountFixture();
  const other = await accountFixture();
  const entry = await fixtures.create({
    name: "ホスト",
    game: "gomoku",
    quickPlay: true,
    roomName: "管理対象",
  });
  const { id } = entry.room;
  const host = await fixtures.connect(entry);
  host.send({ type: "room.game.start" });
  await host.waitFor("room.snapshot", ({ room }) => room.status === "playing");
  await expectListed(id, "管理対象", "playing");

  const clear = (code: string, cookie?: string, requestOrigin = origin) =>
    worker.fetch(
      new Request(`${origin}/api/admin/rooms/${code}/room-name/clear`, {
        method: "POST",
        headers: { Origin: requestOrigin, ...(cookie ? { Cookie: cookie } : {}) },
      }),
      { ...env, ADMIN_ACCOUNT_IDS: JSON.stringify([admin.id]) },
      {} as ExecutionContext,
    );
  expect((await clear(id)).status).toBe(401);
  expect((await clear(id, other.cookie)).status).toBe(403);
  expect((await clear(id, admin.cookie, "https://other.test")).status).toBe(403);
  expect((await clear("invalid", admin.cookie)).status).toBe(400);
  const missing = await clear(await unusedRoomId(), admin.cookie);
  expect(missing.status).toBe(404);
  expect(missing.headers.get("Cache-Control")).toBe("no-store");
  expect((await fixtures.snapshot(id)).room.roomName).toBe("管理対象");
  const stub = env.GAME_ROOM.getByName(id);
  const readStoredRoom = () =>
    runInDurableObject(stub, (_instance, state) => state.storage.kv.get(roomStorageKey));
  const oldRoomSchema = createRoomContract.responseWithSnapshot.shape.snapshot.unwrap().shape.room;
  const before = await readStoredRoom();
  expect(before).toHaveProperty("roomName", "管理対象");
  expect(oldRoomSchema.safeParse(before).success).toBe(false);

  const response = await clear(id, admin.cookie);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const { room } = await host.waitFor(
    "room.snapshot",
    ({ room }) => room.status === "playing" && room.roomName === undefined,
  );
  expect(room).not.toHaveProperty("roomName");
  const stored = await readStoredRoom();
  expect(Object.hasOwn(stored as object, "roomName")).toBe(false);
  expect(oldRoomSchema.parse(stored)).toEqual(room);
  await expectListed(id, undefined, "playing");
  expect(await readIndexName(id)).toEqual({ closed: 0, room_name: null });
  expect((await clear(id, admin.cookie)).status).toBe(200);
});

test("名前付きルームを閉鎖すると索引の room_name を NULL にする", async () => {
  const { room, membership } = await fixtures.create({
    game: "gomoku",
    name: "ホスト",
    quickPlay: false,
    roomName: "閉鎖するルーム",
  });
  await vi.waitFor(async () => {
    expect(await readIndexName(room.id)).toEqual({ closed: 0, room_name: "閉鎖するルーム" });
  });
  await fixtures.leave({ room, membership });
  await vi.waitFor(async () => {
    expect(await readIndexName(room.id)).toEqual({ closed: 1, room_name: null });
  });
});
