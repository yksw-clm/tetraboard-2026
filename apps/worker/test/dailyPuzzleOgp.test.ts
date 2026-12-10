import { env } from "cloudflare:workers";
import { createExecutionContext } from "cloudflare:test";
import { shogiPuzzle } from "@tetraboard/daily-puzzle/samples";
import { applyAction } from "@tetraboard/shogi";
import { beforeEach, expect, test } from "vitest";
import base from "../../web/public/assets/ogp/daily/base.png?inline";
import numbers from "../../web/public/assets/ogp/daily/numbers.png?inline";
import small from "../../web/public/assets/ogp/daily/small-numbers.png?inline";
import pieces from "../../web/public/assets/ogp/daily/pieces.png?inline";
import { composeDailyPuzzlePng, handPlacements } from "../src/dailyPuzzleOgp/compose";
import { layout } from "../src/dailyPuzzleOgp/layout";
import { cacheDailyImage, serveDailyImage } from "../src/dailyPuzzleOgp/serve";
import { assetFixture, files } from "./publicAssetFixtures";
import { fixTestTime } from "./fixedTimeFixture";

const names = ["base", "numbers", "small-numbers", "pieces"];
const imageData = [base, numbers, small, pieces].map((url) => {
  const encoded = url.split(",")[1];
  if (!encoded) throw new Error("Missing image data");
  return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
});
const images = new Map(
  names.map((name, index) => [`/assets/ogp/daily/${name}.png`, imageData[index]!]),
);

function assets(missing = false): Fetcher {
  return {
    async fetch(request: Request) {
      const path = new URL(request.url).pathname;
      const image = images.get(path);
      if (image && !missing)
        return new Response(image.slice().buffer, { headers: { "Content-Type": "image/png" } });
      const file = files[path];
      return file
        ? new Response(request.method === "HEAD" ? null : file.body, {
            headers: { "Content-Type": file.type },
          })
        : new Response("missing", { status: 404 });
    },
  } as Fetcher;
}
function fixture(overrides: Partial<Env> = {}) {
  return assetFixture(
    { DAILY_PUZZLE_ENABLED: "true", ASSETS: assets(), ...overrides },
    createExecutionContext,
  );
}
async function seed(number: number, date: string) {
  await env.APP_DB.prepare("INSERT INTO daily_puzzles VALUES (?,?,?,?,?,?)")
    .bind(number, date, "shogi", JSON.stringify(shogiPuzzle), `ogp-${number}`, Date.now())
    .run();
}
beforeEach(async () => {
  fixTestTime(Date.parse("2026-12-10T03:00:00Z"));
  await caches.default.delete(new Request("https://tetraboard.net/daily/12/og.png?v=3"));
  await env.APP_DB.prepare("DELETE FROM daily_puzzle_results").run();
  await env.APP_DB.prepare("DELETE FROM daily_puzzles").run();
  await seed(12, "2026-12-10");
  await seed(13, "2026-12-11");
});

test("無効時は画像が404、HTMLは従来のnoindex", async () => {
  const f = fixture({ DAILY_PUZZLE_ENABLED: "false" });
  expect((await f.fetch("/daily/12/og.png")).status).toBe(404);
  const response = await f.fetch("/daily/12");
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, follow");
  const html = await response.text();
  expect(html).toContain("<title>TetraBoard</title>");
  expect(html).toContain('<meta name="robots" content="noindex,follow">');
});

test("既存のルーム共有は元のrobotsメタを残し、noindexヘッダーを付ける", async () => {
  const response = await fixture().fetch("/rooms/invalid");
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, follow");
  expect(await response.text()).toContain('<meta name="robots" content="noindex,follow">');
});

test("画像はPNG 1200×630、HEADは本文なし。未来・欠番・不正は404、POSTは405", async () => {
  const f = fixture();
  const response = await f.fetch("/daily/12/og.png?ref=share");
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("image/png");
  expect(response.headers.get("Cache-Control")).toBe("public, max-age=86400");
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
  const bytes = await response.arrayBuffer();
  expect(new DataView(bytes).getUint32(16)).toBe(1200);
  expect(new DataView(bytes).getUint32(20)).toBe(630);
  const head = await f.fetch("/daily/12/og.png", { method: "HEAD" });
  expect(head.status).toBe(200);
  expect((await head.arrayBuffer()).byteLength).toBe(0);
  for (const number of ["13", "99", "0", "-1", "1.5", "abc", "01"]) {
    expect((await f.fetch(`/daily/${number}/og.png`)).status).toBe(404);
  }
  const post = await f.fetch("/daily/12/og.png", { method: "POST" });
  expect(post.status).toBe(405);
  expect(post.headers.get("Allow")).toBe("GET, HEAD");
});

test("合成は決定的で、正解の初手を指した局面とは異なる", async () => {
  const original = await composeDailyPuzzlePng(imageData, 12, shogiPuzzle);
  expect(await composeDailyPuzzlePng(imageData, 12, shogiPuzzle)).toEqual(original);
  const next = applyAction(
    shogiPuzzle.initialState,
    shogiPuzzle.seat,
    shogiPuzzle.solution[0]!.move,
  );
  expect(next.ok).toBe(true);
  if (!next.ok) throw new Error(next.reason);
  expect(
    await composeDailyPuzzlePng(imageData, 12, { ...shogiPuzzle, initialState: next.state }),
  ).not.toEqual(original);
  expect(new Uint8Array(await (await fixture().fetch("/daily/12/og.png")).arrayBuffer())).toEqual(
    original,
  );
});

test("持ち駒の数は駒の右にあり、7種類と歩18枚も右端に収まる", () => {
  const placements = handPlacements({
    rook: 2,
    bishop: 2,
    gold: 2,
    silver: 2,
    knight: 2,
    lance: 2,
    pawn: 18,
  });
  expect(placements).toHaveLength(7);
  expect(placements[0]!.x).toBe(layout.boardX);
  expect(layout.handLabelX).toBe(layout.boardX);
  expect(layout.handY + layout.cell).toBeLessThanOrEqual(layout.height - 8);
  expect(layout.handY + layout.handNumberOffsetY + layout.smallHeight).toBeLessThanOrEqual(
    layout.height - 8,
  );
  expect(layout.handLabelY + layout.handLabelHeight).toBeLessThanOrEqual(layout.height - 8);
  for (const [index, item] of placements.entries()) {
    expect(item.numberX).toBeGreaterThanOrEqual(item.x + layout.cell);
    const end = item.numberX + item.digits.length * layout.smallWidth;
    expect(end).toBeLessThanOrEqual(layout.width);
    if (placements[index + 1]) expect(placements[index + 1]!.x).toBeGreaterThan(end);
  }
});

const description =
  "将棋の3手詰め、四人将棋の1手詰め、リバーシの終盤の最善手、五目並べの四を続けて勝つ手筋の4問。登録なしでブラウザから解けます。";
test.each([
  ["https://tetraboard.net", true],
  ["https://tetraboard-dev.chaossi-lab.workers.dev", false],
  ["http://localhost:5173", false],
] as const)("%s のHTMLは環境に合わせたrobotsと共有メタを返す", async (origin, indexable) => {
  const f = fixture({ APP_ORIGIN: origin });
  for (const [path, canonical, title, image, alt] of [
    [
      "/daily/12?ref=share",
      "/daily/12",
      "今日のパズル #12（12/10） | TetraBoard",
      "/daily/12/og.png",
      "今日のパズル #12 の将棋の問題の局面",
    ],
    [
      "/daily",
      "/daily",
      "今日のパズル | TetraBoard",
      "/assets/ogp/shogi.png",
      "将棋の盤面とTetraBoardのロゴ",
    ],
  ]) {
    const response = await f.fetch(path!);
    expect(response.headers.get("X-Robots-Tag")).toBe(
      indexable
        ? null
        : origin === "https://tetraboard-dev.chaossi-lab.workers.dev"
          ? "noindex, nofollow"
          : "noindex, follow",
    );
    const html = await response.text();
    expect(html).toContain(`<title>${title}</title>`);
    expect(html).toContain(`<meta name="description" content="${description}">`);
    expect(html).toContain(
      `<meta name="robots" content="${indexable ? "index,follow" : "noindex,follow"}">`,
    );
    expect(html).toContain(`<link rel="canonical" href="${origin}${canonical}">`);
    for (const [key, value] of [
      ["og:title", title],
      ["og:description", description],
      ["og:type", "website"],
      ["og:url", `${origin}${canonical}`],
      ["og:image", `${origin}${image}`],
      ["og:image:width", "1200"],
      ["og:image:height", "630"],
      ["og:image:alt", alt],
      ["og:site_name", "TetraBoard"],
    ]) {
      expect(html).toContain(`<meta property="${key}" content="${value}">`);
    }
    for (const [key, value] of [
      ["twitter:card", "summary_large_image"],
      ["twitter:title", title],
      ["twitter:description", description],
      ["twitter:image", `${origin}${image}`],
      ["twitter:image:alt", alt],
    ]) {
      expect(html).toContain(`<meta name="${key}" content="${value}">`);
    }
  }
  for (const path of ["/daily/13", "/daily/99"]) {
    const response = await f.fetch(path);
    expect(response.headers.get("X-Robots-Tag")).toBe(
      origin === "https://tetraboard-dev.chaossi-lab.workers.dev"
        ? "noindex, nofollow"
        : "noindex, follow",
    );
    expect(await response.text()).toContain('<meta name="robots" content="noindex,follow">');
  }
});

test("D1の障害または素材不足は固定画像へ302で退避する", async () => {
  const brokenDb = {
    prepare() {
      throw new Error("D1 unavailable");
    },
  } as unknown as D1Database;
  for (const f of [fixture({ APP_DB: brokenDb }), fixture({ ASSETS: assets(true) })]) {
    const response = await f.fetch("/daily/12/og.png");
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("https://tetraboard.net/assets/ogp/shogi.png");
  }
});

test("キャッシュ保存の失敗は生成したPNGを捨てない", async () => {
  const brokenContext = {
    waitUntil() {
      throw new Error("waitUntil failed");
    },
  } as unknown as ExecutionContext;
  const request = new Request("https://cache-failure.test/daily/12/og.png");
  await caches.default.delete(new Request("https://cache-failure.test/daily/12/og.png?v=3"));
  const response = await serveDailyImage(
    request,
    assets(),
    { ...env, DAILY_PUZZLE_ENABLED: "true" },
    12,
    brokenContext,
  );
  expect(response?.status).toBe(200);
  expect(response?.headers.get("Content-Type")).toBe("image/png");

  const image = new Response("generated image");
  const throwingCache = {
    put() {
      throw new Error("put failed");
    },
  } as unknown as Cache;
  expect(() => cacheDailyImage(throwingCache, request, image, brokenContext)).not.toThrow();
  let pending: Promise<unknown> | undefined;
  const context = {
    waitUntil(promise: Promise<unknown>) {
      pending = promise;
    },
  } as ExecutionContext;
  const rejectingCache = {
    put() {
      return Promise.reject(new Error("put rejected"));
    },
  } as unknown as Cache;
  cacheDailyImage(rejectingCache, request, image, context);
  expect(pending).toBeDefined();
  await expect(pending).resolves.toBeUndefined();
  expect(await image.text()).toBe("generated image");
});
