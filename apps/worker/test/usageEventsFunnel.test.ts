import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import worker from "../src/worker";

const browserId = "01234567-89ab-4cde-8fab-0123456789ab";
const room = "11111111-2222-4333-8444-555555555555";
const game = "reversi";

function fixture() {
  const write = vi.fn((_point: AnalyticsEngineDataPoint) => {});
  const databaseRead = vi.fn(() => {
    throw new Error("funnel events must not read D1");
  });
  return {
    write,
    databaseRead,
    post(body: unknown, overrides: Record<string, string | null> = {}) {
      const headers = new Headers({
        Origin: env.APP_ORIGIN,
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 Chrome/130.0.0.0",
        Cookie: `tetraboard-2026.analytics=${browserId}; session=example`,
      });
      for (const [name, value] of Object.entries(overrides)) {
        if (value === null) headers.delete(name);
        else headers.set(name, value);
      }
      return worker.fetch(
        new Request("http://localhost:8787/api/funnel-events", {
          method: "POST",
          headers,
          body: typeof body === "string" ? body : JSON.stringify(body),
        }),
        {
          ...env,
          APP_DB: { prepare: databaseRead } as unknown as D1Database,
          USAGE_EVENTS: { writeDataPoint: write } as unknown as AnalyticsEngineDataset,
        },
        {} as ExecutionContext,
      );
    },
  };
}

test.each([
  [{ name: "page_viewed", page: "lobby", game }, ["lobby"], [], ""],
  [{ name: "page_viewed", page: "room", game: null }, ["room"], [], ""],
  [{ name: "entry_opened", intent: "quick", game }, ["quick"], [], ""],
  [{ name: "entry_submitted", intent: "join", game }, ["join"], [], ""],
  [
    { name: "room_created", intent: "create", game, roomInstanceId: room, cpus: 1 },
    ["create"],
    [1],
    room,
  ],
  [{ name: "room_joined", intent: "join", game, roomInstanceId: room }, ["join"], [], room],
  [
    { name: "entry_failed", intent: "join", game, reason: "room_full" },
    ["join", "room_full"],
    [],
    "",
  ],
] as const)("%j をブラウザIDだけで記録し、D1を読まない", async (body, details, doubles, id) => {
  const client = fixture();
  const response = await client.post(body);
  expect(response.status).toBe(204);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(client.write.mock.calls).toEqual([
    [
      {
        indexes: [body.name],
        blobs: [body.name, "0", body.game ?? "", browserId, "", id, ...details],
        doubles,
      },
    ],
  ]);
  expect(client.databaseRead).not.toHaveBeenCalled();
});

test.each([
  ["不正なJSON", "{"],
  ["未知のイベント", { name: "visit_started", page: "lobby", game }],
  ["サーバーで記録するイベント", { name: "guest_created" }],
  ["未知の画面", { name: "page_viewed", page: "/rooms/12345", game }],
  ["自由入力の理由", { name: "entry_failed", intent: "join", game, reason: "満室でした" }],
  ["余分な項目", { name: "entry_opened", intent: "quick", game, accountId: "example" }],
  [
    "CPUの数が範囲外",
    { name: "room_created", intent: "quick", game, roomInstanceId: room, cpus: 4 },
  ],
  ["ルームIDがUUIDでない", { name: "room_joined", intent: "join", game, roomInstanceId: "12345" }],
  ["本文の上限超過", JSON.stringify({ name: "entry_opened", intent: "quick", game }).padEnd(513)],
] as const)("%s は記録せず400を返す", async (_label, body) => {
  const client = fixture();
  expect((await client.post(body)).status).toBe(400);
  expect(client.write).not.toHaveBeenCalled();
});

test.each([
  ["Cookie", null],
  ["User-Agent", "curl/8.7.1"],
  ["User-Agent", "Mozilla/5.0 HeadlessChrome"],
] as const)("%s が %s の場合は記録せず204を返す", async (header, value) => {
  const client = fixture();
  const body = { name: "entry_opened", intent: "quick", game };
  expect((await client.post(body, { [header]: value })).status).toBe(204);
  expect(client.write).not.toHaveBeenCalled();
});

test("自サイトと一致しないOriginは403を返す", async () => {
  const client = fixture();
  const body = { name: "entry_opened", intent: "quick", game };
  expect((await client.post(body, { Origin: "https://example.org" })).status).toBe(403);
  expect(client.write).not.toHaveBeenCalled();
});
