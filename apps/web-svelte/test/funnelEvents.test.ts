import { afterEach, expect, test } from "bun:test";
import { pageViewed } from "../src/lib/client/funnelEvents.ts";

const sent: unknown[] = [];
const original = globalThis.navigator;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    sendBeacon: (url: string, body: Blob) => {
      sent.push(body.text().then((text) => ({ url, body: JSON.parse(text) })));
      return true;
    },
  },
});
afterEach(() => {
  sent.length = 0;
});
process.on("exit", () => Object.defineProperty(globalThis, "navigator", { value: original }));

test("画面の中でパスが変わったときだけ page_viewed を送る", async () => {
  pageViewed(undefined, "/games/shogi");
  pageViewed("/games/shogi", "/games/shogi");
  pageViewed("/", "/terms");
  pageViewed("/", "/admin/users");
  expect(sent).toHaveLength(0);

  pageViewed("/", "/games/four-shogi");
  expect(await Promise.all(sent)).toEqual([
    {
      url: "/api/funnel-events",
      body: { name: "page_viewed", page: "lobby", game: "four-shogi" },
    },
  ]);
});
