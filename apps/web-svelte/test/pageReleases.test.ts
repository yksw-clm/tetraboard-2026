import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { shouldReloadPage } from "../src/lib/navigation.ts";
import { releaseGroups, routeGroups, type RouteGroup } from "../src/lib/routeGroups.ts";
import {
  parsePageReleases,
  passThroughRouteIds,
  shouldPassThrough,
} from "../src/lib/server/pageReleases.ts";

type WranglerVars = { APP_ORIGIN: string; PAGE_RELEASES: unknown };

/** wrangler.jsonc の各環境の vars（コメントは行の頭の // だけなので、その行を除いて読む）。 */
function wranglerVars() {
  const text = readFileSync(join(import.meta.dirname, "../wrangler.jsonc"), "utf8")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");
  const config = JSON.parse(text) as {
    vars: WranglerVars;
    env: Record<"development" | "production", { vars: WranglerVars }>;
  };
  return {
    local: config.vars,
    development: config.env.development.vars,
    production: config.env.production.vars,
  };
}

// まとまりごとに 1 つずつ、まだないページのルートを置いた表（どのまとまりのページもまだないため）。
const sampleRoutes: Record<string, RouteGroup> = {
  "/lobby": "public",
  "/preferences": "account",
  "/rooms/[id]": "board",
  "/_web/healthz": "always",
  "/_web/dev/shell": "development",
};
const sampleGroupOf = (routeId: string) => sampleRoutes[routeId];

describe("本番の設定", () => {
  const vars = wranglerVars().production;
  const releases = parsePageReleases(vars.PAGE_RELEASES);

  test("初期値はすべてのまとまりがオフ", () => {
    expect(vars.APP_ORIGIN).toBe("https://tetraboard.net");
    for (const group of releaseGroups) expect(releases[group]).toBe(false);
    expect(releases.withheldRoutes).toEqual([]);
  });

  test("オフのまとまりのページと試しのページはサーバーの Worker へ渡し、死活確認だけ自分で返す", () => {
    for (const [routeId, group] of Object.entries(sampleRoutes))
      expect(shouldPassThrough(routeId, releases, true, sampleGroupOf)).toBe(group !== "always");
    for (const [routeId, group] of Object.entries(routeGroups))
      expect(shouldPassThrough(routeId, releases, true)).toBe(group !== "always");
  });
});

describe.each(["local", "development"] as const)("%s の設定", (name) => {
  const vars = wranglerVars()[name];
  const releases = parsePageReleases(vars.PAGE_RELEASES);

  test("すべてのまとまりがオンで、どのページも自分で返す", () => {
    for (const group of releaseGroups) expect(releases[group]).toBe(true);
    for (const routeId of Object.keys(sampleRoutes))
      expect(shouldPassThrough(routeId, releases, false, sampleGroupOf)).toBe(false);
    for (const routeId of Object.keys(routeGroups))
      expect(shouldPassThrough(routeId, releases, false)).toBe(false);
  });
});

describe("shouldPassThrough", () => {
  const on = parsePageReleases({ public: true, account: true, board: true });

  test("自分のルートにないもの、表にないルートは渡す", () => {
    expect(shouldPassThrough(null, on, false)).toBe(true);
    expect(shouldPassThrough("/unknown", on, false, sampleGroupOf)).toBe(true);
  });

  test("まとまりごとに切り替える", () => {
    const publicOnly = parsePageReleases({ public: true });
    expect(shouldPassThrough("/lobby", publicOnly, true, sampleGroupOf)).toBe(false);
    expect(shouldPassThrough("/preferences", publicOnly, true, sampleGroupOf)).toBe(true);
    expect(shouldPassThrough("/rooms/[id]", publicOnly, true, sampleGroupOf)).toBe(true);
  });

  test("withheldRoutes のページは、まとまりがオンでも渡す", () => {
    const withheld = parsePageReleases({ public: true, withheldRoutes: ["/lobby"] });
    expect(shouldPassThrough("/lobby", withheld, true, sampleGroupOf)).toBe(true);
  });

  test("試しのページは本番だけ渡す", () => {
    expect(shouldPassThrough("/_web/dev/shell", on, true)).toBe(true);
    expect(shouldPassThrough("/_web/dev/shell", on, false)).toBe(false);
  });
});

describe("画面の中の遷移", () => {
  const releases = parsePageReleases({
    public: true,
    account: false,
    board: true,
    withheldRoutes: ["/rooms/[id]"],
  });

  test("オフのまとまりと止めたページに、本番だけ試しのページを加える", () => {
    expect(passThroughRouteIds(releases, false, sampleRoutes)).toEqual([
      "/preferences",
      "/rooms/[id]",
    ]);
    expect(passThroughRouteIds(releases, true, sampleRoutes)).toEqual([
      "/preferences",
      "/rooms/[id]",
      "/_web/dev/shell",
    ]);
  });

  test("止めたルートへのリンクだけページ全体の読み込みに切り替える", () => {
    const ids = passThroughRouteIds(releases, false, sampleRoutes);
    expect(shouldReloadPage("/rooms/[id]", ids)).toBe(true);
    expect(shouldReloadPage("/preferences", ids)).toBe(true);
    expect(shouldReloadPage("/lobby", ids)).toBe(false);
    expect(shouldReloadPage(null, ids)).toBe(false);
  });
});

describe("parsePageReleases", () => {
  test("変数がない、形が違うときはすべてオフ", () => {
    for (const value of [undefined, null, "public", 1, []])
      expect(parsePageReleases(value)).toEqual({
        public: false,
        account: false,
        board: false,
        withheldRoutes: [],
      });
  });

  test("true だけをオンにし、文字列でないルート ID は捨てる", () => {
    expect(
      parsePageReleases({ public: "true", account: true, board: 1, withheldRoutes: ["/a", 2] }),
    ).toEqual({ public: false, account: true, board: false, withheldRoutes: ["/a"] });
  });
});
