import type { BoardModeration } from "@tetraboard/protocol/board";
import { afterEach, expect, test } from "vitest";
import { accountFixture, adminAccountFixture } from "./accountFixtures";
import {
  allPostsPath,
  boardAdminPage,
  boardAdminRequest,
  boardPath,
  boardPostFixture,
  boardRequest,
  postNumber,
  readTimeline,
  resetBoard,
} from "./boardFixtures";

type Account = Awaited<ReturnType<typeof accountFixture>>;
afterEach(resetBoard);

function operate(admin: Account, input: BoardModeration) {
  return boardAdminRequest(admin.id, {
    method: "POST",
    headers: admin.headers,
    body: JSON.stringify(input),
  });
}

async function posts() {
  const admin = await adminAccountFixture();
  const user = await accountFixture();
  const now = Date.now();
  const official = boardPostFixture({
    accountId: admin.id,
    gameId: "four-shogi",
    postedAtMs: now - 3000,
    text: "掲示板をはじめました。",
  });
  const own = boardPostFixture({ accountId: user.id, postedAtMs: now - 1000 });
  const reply = boardPostFixture({ accountId: admin.id, parentId: own.id, postedAtMs: now });
  const another = boardPostFixture({ accountId: admin.id, postedAtMs: now - 2000 });
  for (const post of [official, own, reply, another]) await post.statement.run();
  return { admin, user, official, own, reply, another };
}

test("管理者の投稿を番号で固定し、?pinned=1 ではどの掲示板でも別の欄で先頭に返す", async () => {
  const { admin, official, own, another } = await posts();
  const number = await postNumber(official.id);
  expect((await operate(admin, { action: "pin", postNumber: number })).status).toBe(200);
  expect(await boardAdminPage(admin)).toMatchObject({
    pinnedPost: { postId: official.id, postNumber: number, gameId: "four-shogi" },
  });

  for (const path of [allPostsPath, boardPath, "/games/gomoku/posts"]) {
    const page = await readTimeline(`${path}?pinned=1`);
    expect(page.pinned?.map((post) => post.id)).toEqual([official.id]);
    expect(page.posts.map((post) => post.id)).not.toContain(official.id);
  }
  expect((await readTimeline(`${allPostsPath}?pinned=1`)).posts.map((p) => p.id)).toEqual([
    own.id,
    another.id,
  ]);
  const page = await readTimeline(`${allPostsPath}?pinned=1&limit=1`);
  const next = await readTimeline(
    `${allPostsPath}?pinned=1&limit=1&before=${encodeURIComponent(page.nextCursor!)}`,
  );
  expect(next.pinned).toBeUndefined();
  expect(next.posts.map((p) => p.id)).toEqual([another.id]);
});

test("?pinned=1 を付けなければ今までどおり新しい順に並べ、pinned の欄を返さない", async () => {
  const { admin, official, own, another } = await posts();
  await operate(admin, { action: "pin", postId: official.id });
  const page = await readTimeline(allPostsPath);
  expect(page.pinned).toBeUndefined();
  expect(page.posts.map((post) => post.id)).toEqual([own.id, another.id, official.id]);
});

test("固定は 1 件で、解除でき、管理者以外の投稿・返信・削除済みは固定できない", async () => {
  const { admin, official, own, reply, another } = await posts();
  await operate(admin, { action: "pin", postId: official.id });
  await operate(admin, { action: "pin", postId: another.id });
  expect((await boardAdminPage(admin)).pinnedPost?.postId).toBe(another.id);

  for (const postId of [own.id, reply.id]) {
    const response = await operate(admin, { action: "pin", postId });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      message: "固定できるのは、管理者が書いた公開中の投稿だけです。",
    });
  }
  expect((await boardAdminPage(admin)).pinnedPost?.postId).toBe(another.id);

  expect((await operate(admin, { action: "unpin" })).status).toBe(200);
  expect((await boardAdminPage(admin)).pinnedPost).toBeNull();
  expect((await readTimeline(`${allPostsPath}?pinned=1`)).pinned).toEqual([]);

  await operate(admin, { action: "pin", postId: official.id });
  await operate(admin, { action: "delete", postId: official.id });
  expect((await boardAdminPage(admin)).pinnedPost).toBeNull();
  expect((await readTimeline(`${allPostsPath}?pinned=1`)).pinned).toEqual([]);
  expect((await operate(admin, { action: "pin", postId: official.id })).status).toBe(404);
});

test("pinned の値が違えば 400 にする", async () => {
  const response = await boardRequest(`${allPostsPath}?pinned=yes`);
  expect(response.status).toBe(400);
});
