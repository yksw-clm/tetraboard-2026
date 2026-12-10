import { env, exports } from "cloudflare:workers";
import { createRoomContract, getRoomContract } from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/privacy";
import { expect, test } from "vitest";
import { roomEntryProfile } from "../src/flows/accountSeats/entryProfile";

function post(path: string, body: unknown, origin?: string) {
  return exports.default.fetch(
    new Request(`${env.APP_ORIGIN}/api${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Legal-Consent": legalVersion,
        ...(origin ? { Origin: origin } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

async function roomCount() {
  const row = await env.APP_DB.prepare("SELECT COUNT(*) AS count FROM room_index").first<{
    count: number;
  }>();
  return row!.count;
}

test("名前だけのルーム作成は Origin を検査してから作成する", async () => {
  const body = { name: "ホスト", quickPlay: false, mode: "singles" };
  const before = await roomCount();
  for (const origin of [undefined, "https://evil.example"]) {
    const response = await post("/rooms", body, origin);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "unauthorized" });
    expect(await roomCount()).toBe(before);
  }
  const response = await post("/rooms", body, env.APP_ORIGIN);
  expect(response.status).toBe(201);
});

test("名前だけの入室は Origin を検査してから参加者を追加する", async () => {
  const created = await post(
    "/rooms",
    { name: "ホスト", quickPlay: false, mode: "singles" },
    env.APP_ORIGIN,
  );
  expect(created.status).toBe(201);
  const { room } = createRoomContract.response.parse(await created.json());
  const participants = async () => {
    const response = await exports.default.fetch(
      new Request(`${env.APP_ORIGIN}/api/rooms/${room.id}`),
    );
    return getRoomContract.response.parse(await response.json()).room.players.length;
  };
  const before = await participants();
  for (const origin of [undefined, "https://evil.example"]) {
    const response = await post(`/rooms/${room.id}/players`, { name: "参加者" }, origin);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "unauthorized" });
    expect(await participants()).toBe(before);
  }
  const response = await post(`/rooms/${room.id}/players`, { name: "参加者" }, env.APP_ORIGIN);
  expect(response.status).toBe(200);
  expect(await participants()).toBe(before + 1);
});

test("同意、Origin、名前の順に検査する", async () => {
  const request = (headers: HeadersInit) => new Request(env.APP_ORIGIN, { headers });
  await expect(roomEntryProfile(request({}), env)).rejects.toMatchObject({
    code: "consent_required",
  });
  await expect(
    roomEntryProfile(request({ "X-Legal-Consent": legalVersion }), env),
  ).rejects.toMatchObject({ code: "unauthorized" });
  await expect(
    roomEntryProfile(request({ "X-Legal-Consent": legalVersion, Origin: env.APP_ORIGIN }), env),
  ).rejects.toMatchObject({ code: "invalid_request" });
});
