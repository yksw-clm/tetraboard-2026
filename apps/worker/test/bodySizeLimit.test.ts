import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { bodySizeLimit } from "../src/routes/bodySizeLimit";
import worker from "../src/worker";
import { AcceptedGameRequest } from "./acceptedGameRequest";
import { created, leave, request, snapshot } from "./accountRoomsFixtures";

const limit = 64 * 1024;

test("大きい本文ではルーム作成と参加を行わない", async () => {
  const entry = await created();
  try {
    const count = () =>
      env.APP_DB.prepare("SELECT COUNT(*) AS n FROM room_index").first<number>("n");
    const before = await count();
    const players = (await snapshot(entry.room.id)).players;
    for (const path of ["/api/rooms", `/api/rooms/${entry.room.id}/players`]) {
      for (const length of [undefined, "1", String(limit + 1)]) {
        const headers = new Headers({ "Content-Type": "application/json" });
        if (length) headers.set("Content-Length", length);
        const body = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(" ".repeat(limit + 1)));
            controller.close();
          },
        });
        const response = await worker.fetch(
          new AcceptedGameRequest(`https://example.com${path}`, { method: "POST", headers, body }),
          env,
          {} as ExecutionContext,
        );
        expect(response.status).toBe(413);
        expect(await response.text()).toBe("");
      }
    }
    expect(await count()).toBe(before);
    expect((await snapshot(entry.room.id)).players).toEqual(players);
  } finally {
    await leave(entry.room.id, entry.membership.token);
  }
});

test("申告が超過なら読まずに拒否し、通過した本文と長さを後続に渡す", async () => {
  const pull = vi.fn();
  const rejected = await bodySizeLimit(
    new Request("https://example.com/", {
      method: "POST",
      headers: { "Content-Length": String(limit + 1) },
      body: new ReadableStream({ pull }, { highWaterMark: 0 }),
    }),
  );
  expect(rejected).toBeInstanceOf(Response);
  expect((rejected as Response).status).toBe(413);
  expect(pull).not.toHaveBeenCalled();
  const accepted = await bodySizeLimit(
    new Request("https://example.com/", {
      method: "POST",
      headers: { "Content-Length": "1" },
      body: "hello",
    }),
  );
  expect(accepted).toBeInstanceOf(Request);
  expect(accepted.headers.get("Content-Length")).toBe("1");
  expect(await accepted.text()).toBe("hello");
  const forged = new Request("https://example.com/", {
    method: "POST",
    headers: { "Content-Length": "1" },
    body: "a".repeat(limit + 1),
  });
  expect(forged.headers.get("Content-Length")).toBe("1");
  expect(((await bodySizeLimit(forged)) as Response).status).toBe(413);
  expect((await request("/healthz")).status).toBe(200);
});

test("大きい本文の例外は /api の有無とメソッドを区別する", async () => {
  for (const [method, path] of [
    ["POST", "/account/setup"],
    ["PATCH", "/account/profile"],
    ["POST", "/feedback"],
    ["POST", "/account/supporter/profile-header"],
    ["POST", "/payments/stripe/webhook"],
  ]) {
    for (const prefix of ["", "/api"]) {
      const input = new Request(`https://example.com${prefix}${path}`, {
        method,
        body: "a".repeat(limit + 1),
      });
      expect(await bodySizeLimit(input)).toBe(input);
      const denied = await bodySizeLimit(
        new Request(`https://example.com${prefix}${path}`, {
          method: "PUT",
          body: "a".repeat(limit + 1),
        }),
      );
      expect((denied as Response).status).toBe(413);
    }
  }
});
