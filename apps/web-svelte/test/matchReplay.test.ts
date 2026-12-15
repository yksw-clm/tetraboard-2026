import { afterAll, beforeAll, expect, test } from "bun:test";
import type { ViteDevServer } from "vite";
import { matchShareMetadata } from "@tetraboard/protocol/match-sharing";
import { roomShareMetadata } from "@tetraboard/protocol/room-sharing";
import { createPageServer, renderRoute } from "./pageServer.ts";
import { publicMatchPage, replayPage } from "../src/lib/server/match.ts";
import { pageKind } from "../build/pageBudgets.ts";
import { routeGroup } from "../src/lib/routeGroups.ts";
import { initialReplayIndex } from "../src/lib/replay/initialReplayIndex.ts";

let server: ViteDevServer;
beforeAll(async () => {
  server = await createPageServer();
});
afterAll(async () => {
  await server?.close();
});
const origin = "https://dev.tetraboard.net";
const { detail: match } = await Bun.file(
  new URL("../../../test-fixtures/matches/gomoku-on-five.json", import.meta.url),
).json();
delete match.selfPlayerId;

for (const status of [200, 400, 404, 503]) {
  test(
    "公開棋譜は取得結果 " + status + " でも HTML を返し、共有カードだけを切り替える",
    async () => {
      const requests: Request[] = [];
      const env = {
        APP_ORIGIN: origin,
        API: {
          async fetch(request: Request) {
            requests.push(request);
            return Response.json({ match }, { status });
          },
        },
      };
      const headers = new Headers();
      const id = status === 400 ? "invalid" : match.id;
      const url = new URL("/matches/" + id + "/?position=1", origin);
      const data = await publicMatchPage(
        env,
        (values) => Object.entries(values).forEach(([k, v]) => headers.set(k, v)),
        id,
        url,
      );
      expect(data.position).toBe("1");
      expect(requests.length).toBe(status === 400 ? 0 : 1);
      if (requests[0]) {
        expect(requests[0].url).toBe(origin + "/api/matches/" + id);
        expect(requests[0].headers.has("Cookie")).toBe(false);
      }
      expect(headers.get("Cache-Control")).toBe("no-store");
      expect(headers.get("X-Robots-Tag")).toBe("noindex, follow");
      const { head, body } = await renderRoute(server, "matches/[matchId]/+page", data);
      const meta =
        status === 200 ? matchShareMetadata(origin, match) : roomShareMetadata(origin, null);
      expect(head).toContain("<title>" + meta.title + "</title>");
      expect(head).toContain('name="robots" content="noindex,follow"');
      for (const tag of meta.tags)
        expect(head).toContain(tag.kind + '="' + tag.key + '" content="' + tag.value + '"');
      expect(JSON.stringify(data)).not.toContain("participants");
      expect(body).toContain("棋譜を読み込んでいます");
      expect(body).not.toContain(match.participants[0].name);
    },
  );
}
test("本人棋譜のSSRは読み込み表示だけを返す", async () => {
  const data = replayPage(
    (headers) => expect(headers["Cache-Control"]).toBe("no-store"),
    match.id,
    new URL(origin),
  );
  const { body } = await renderRoute(server, "account/matches/[matchId]/+page", data);
  expect(body).toContain("棋譜を読み込んでいます");
  expect(body).not.toContain("棋譜の操作");
});
test("公開単位を分け、どちらも盤面の予算で測る", () => {
  for (const [route, group] of [
    ["/matches/[matchId]", "public"],
    ["/account/matches/[matchId]", "account"],
  ] as const) {
    expect(routeGroup(route)).toBe(group);
    expect(pageKind(route)).toBe("board");
  }
});
test("局面指定は範囲内の数字だけを採用する", () => {
  for (const position of [null, "", "-1", "2.5", " 1", "4", "1e0"])
    expect(initialReplayIndex(position, 4)).toBe(3);
  expect(initialReplayIndex("02", 4)).toBe(2);
});
