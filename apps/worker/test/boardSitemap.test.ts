import { env } from "cloudflare:workers";
import { afterEach, expect, test } from "vitest";
import { accountFixture } from "./accountFixtures";
import { boardPostFixture, resetBoard } from "./boardFixtures";
import { assetFixture } from "./publicAssetFixtures";

afterEach(resetBoard);

const postedAtMs = Date.UTC(2026, 0, 1);
const sitemapPath = "/sitemap-posts.xml";
const postId = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;

async function seedPosts(accountId: string, count: number, text: string, thirdText = text) {
  await env.APP_DB.prepare(`WITH RECURSIVE numbers(n) AS (
    SELECT 1 UNION ALL SELECT n+1 FROM numbers WHERE n<?
  )
  INSERT INTO board_posts(id,game_id,account_id,body,posted_at_ms,request_id,body_hash)
  SELECT printf('aaaaaaaa-aaaa-4aaa-8aaa-%012d',n),'shogi',?,
    CASE WHEN n=3 THEN ? ELSE ? END,?,CAST(n AS TEXT),'fixture' FROM numbers`)
    .bind(count, accountId, thirdText, text, postedAtMs)
    .run();
}

async function sitemapNumbers(assets = assetFixture()) {
  const response = await assets.fetch(sitemapPath);
  expect(response.status).toBe(200);
  const xml = await response.text();
  return [...xml.matchAll(/<loc>https:\/\/tetraboard\.net\/posts\/([1-9]\d*)<\/loc>/g)].map(
    ([, number]) => Number(number),
  );
}

async function numbersForIds(ids: number[]) {
  const { results } = await env.APP_DB.prepare(
    "SELECT post_id,number FROM board_post_numbers",
  ).all<{ post_id: string; number: number }>();
  const byId = new Map(results.map(({ post_id, number }) => [post_id, number]));
  return ids.map((id) => byId.get(postId(id)));
}

test("候補が1,000件を超えても同じ投稿日時の投稿をID順にたどる", async () => {
  const { id: accountId } = await accountFixture();
  await seedPosts(accountId, 1002, "文".repeat(50), "❤️".repeat(49));
  // 最初のバッチの末尾にある n=3 は書記素の判定で落ちます。
  const expected = Array.from({ length: 1002 }, (_, i) => 1002 - i).filter((n) => n !== 3);
  expect(await sitemapNumbers()).toEqual(await numbersForIds(expected));
});

test("長い書記素を含む本文は1回数MBに収め、返信がある行には本文を含めない", async () => {
  const { id: accountId } = await accountFixture();
  const longText = `か${"\u3099".repeat(20_000)}${"文".repeat(49)}`;
  const count = 72;
  await seedPosts(accountId, count, longText, "短い投稿");
  await boardPostFixture({ accountId, parentId: postId(3), postedAtMs }).statement.run();

  const batches: number[] = [];
  const assets = assetFixture({
    APP_DB: {
      prepare: (sql: string) => ({
        bind: (...params: unknown[]) => ({
          async all() {
            const page = await env.APP_DB.prepare(sql)
              .bind(...params)
              .all<{ id: string; text: string }>();
            const replied = page.results.find(({ id }) => id === postId(3));
            if (replied) expect(replied.text).toBe("");
            batches.push(new TextEncoder().encode(JSON.stringify(page.results)).byteLength);
            return page;
          },
        }),
      }),
    } as unknown as D1Database,
  });
  const expected = Array.from({ length: count }, (_, i) => count - i);
  expect(await sitemapNumbers(assets)).toEqual(await numbersForIds(expected));
  expect(batches.filter((bytes) => bytes > 2)).toHaveLength(2);
  expect(Math.max(...batches)).toBeLessThan(5 * 1024 * 1024);
});

test("サイトマップはGETとHEADだけを受け付け、読み取り障害時は503を返す", async () => {
  const assets = assetFixture({ APP_DB: undefined });
  const rejected = await assets.fetch(sitemapPath, { method: "POST" });
  expect(rejected.status).toBe(405);
  expect(rejected.headers.get("Allow")).toBe("GET, HEAD");
  const response = await assets.fetch(sitemapPath);
  expect(response.status).toBe(503);
  expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.text()).toBe("Service Unavailable");
  const head = await assets.fetch(sitemapPath, { method: "HEAD" });
  expect(head.status).toBe(503);
  expect(head.body).toBeNull();
});

test("サイトマップの読み取りが期限を超えたら503を返す", async () => {
  const assets = assetFixture({
    APP_DB: {
      prepare: () => ({ bind: () => ({ all: () => new Promise(() => {}) }) }),
    } as unknown as D1Database,
  });
  const response = await assets.fetch(sitemapPath);
  expect(response.status).toBe(503);
  expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("投稿のサイトマップAPIは検索対象の公開番号と最終更新時刻だけを返す", async () => {
  const { id } = await accountFixture();
  await seedPosts(id, 3, "文".repeat(50), "短い投稿");
  const numbers = await numbersForIds([2, 1]);
  const response = await assetFixture().fetch("/api/sitemap/posts");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    posts: numbers.map((publicNumber) => ({ publicNumber, lastModifiedAtMs: postedAtMs })),
  });
});

test("投稿のサイトマップAPIは読み取り障害時に503を返す", async () => {
  const response = await assetFixture({ APP_DB: undefined }).fetch("/api/sitemap/posts");
  expect(response.status).toBe(503);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});
