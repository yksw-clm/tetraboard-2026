import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { gameFavoritesResponseSchema } from "@tetraboard/protocol";
import { accountFixture, origin } from "./accountFixtures";
import { guest, link, request, trackGuestAccountRooms } from "./guestAccountsFixtures";
import { deleteAccountData } from "../src/flows/accountPurge/deletionCleanup";

trackGuestAccountRooms();

const favorites = async (headers: Record<string, string>) => {
  const response = await request("/account/game-favorites", { headers });
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return gameFavoritesResponseSchema.parse(await response.json()).games;
};
const change = (method: "PUT" | "DELETE", game: string, headers: Record<string, string>) =>
  request(`/account/game-favorites/${game}`, { method, headers });
const savedRows = async (accountId: string) =>
  (
    await env.APP_DB.prepare(
      "SELECT game FROM account_game_favorites WHERE account_id=? ORDER BY game",
    )
      .bind(accountId)
      .all<{ game: string }>()
  ).results.map((row) => row.game);

test("登録者は★を付け外しでき、共通のゲーム順で返る", async () => {
  const user = await accountFixture();
  expect(await favorites(user.headers)).toEqual([]);
  for (const game of ["gomoku", "four-shogi", "four-shogi"]) {
    const response = await change("PUT", game, user.headers);
    expect(response.status).toBe(200);
  }
  expect(await favorites(user.headers)).toEqual(["four-shogi", "gomoku"]);
  const removed = await change("DELETE", "four-shogi", user.headers);
  expect(gameFavoritesResponseSchema.parse(await removed.json()).games).toEqual(["gomoku"]);
  expect((await change("DELETE", "four-shogi", user.headers)).status).toBe(200);
  expect(await favorites(user.headers)).toEqual(["gomoku"]);
});

test("本人がいない、操作元が違う、ゲームが違うときは変えない", async () => {
  const user = await accountFixture();
  const anonymous = await request("/account/game-favorites", { headers: { Origin: origin } });
  expect(anonymous.status).toBe(401);
  expect(await anonymous.json()).toMatchObject({ error: "identity_required" });
  expect((await change("PUT", "shogi", { Origin: origin })).status).toBe(401);
  expect((await change("PUT", "shogi", { Cookie: user.cookie })).status).toBe(403);
  expect(
    (await change("PUT", "shogi", { Cookie: user.cookie, Origin: "https://example.com" })).status,
  ).toBe(403);
  expect((await change("PUT", "chess", user.headers)).status).toBe(404);
  expect(await savedRows(user.id)).toEqual([]);
});

test("ゲストも★を付けられる", async () => {
  const g = await guest();
  expect((await change("PUT", "reversi", g.headers)).status).toBe(200);
  expect(await favorites(g.headers)).toEqual(["reversi"]);
});

test("1分あたりの変更が多すぎると429にする", async () => {
  const user = await accountFixture();
  for (let i = 0; i < 60; i++)
    expect((await change(i % 2 ? "DELETE" : "PUT", "shogi", user.headers)).status).toBe(200);
  expect((await change("PUT", "shogi", user.headers)).status).toBe(429);
  expect(await favorites(user.headers)).toEqual([]);
});

test("既存アカウントへの統合では、ゲストの★を統合先へ和集合で移す", async () => {
  const g = await guest();
  for (const game of ["four-reversi", "gomoku"]) await change("PUT", game, g.headers);
  const linked = await link(g);
  await change("PUT", "gomoku", linked.target.headers);
  await change("PUT", "shogi", linked.target.headers);
  expect(
    (await request("/account/guest-merge", { method: "POST", headers: linked.headers })).status,
  ).toBe(200);
  expect(await favorites(linked.target.headers)).toEqual(["four-reversi", "shogi", "gomoku"]);
  expect(await savedRows(g.id)).toEqual([]);
});

test("退会の削除処理で★を消す", async () => {
  const other = await accountFixture();
  await change("PUT", "four-gomoku", other.headers);
  await deleteAccountData(env, other.id);
  expect(await savedRows(other.id)).toEqual([]);
});
