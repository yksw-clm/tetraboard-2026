import { env } from "cloudflare:workers";
import { afterEach, expect, test } from "vitest";
import { gameIds, lobbyGamesSchema, type GameId } from "@tetraboard/protocol";
import { accountFixture, origin } from "./accountFixtures";
import { request } from "./guestAccountsFixtures";
import { readGamePopularity, readRecommendation } from "../src/adapters/record/lobbyGameTrends";

const dayMs = 24 * 60 * 60 * 1000;
// ほかのテストの対局が集計の期間に入らないよう、テストごとに先の時刻を「今」にします。
let now = Date.now();
const futureNow = (offsetDays: number) => (now = Date.now() + offsetDays * dayMs);

const createdMatches: string[] = [];
afterEach(async () => {
  const ids = createdMatches.splice(0);
  if (ids.length === 0) return;
  await env.APP_DB.batch(
    ids.flatMap((id) => [
      env.APP_DB.prepare("DELETE FROM account_match_history WHERE match_id=?").bind(id),
      env.APP_DB.prepare("DELETE FROM matches WHERE id=?").bind(id),
    ]),
  );
});

async function match(game: GameId, accountIds: string[], startedAtMs = now - dayMs) {
  const id = crypto.randomUUID();
  createdMatches.push(id);
  await env.APP_DB.batch([
    env.APP_DB.prepare(
      "INSERT INTO matches(id,game,mode,started_at_ms,ended_at_ms,record_json) VALUES(?,?,?,?,?,'{}')",
    ).bind(id, game, "singles", startedAtMs, startedAtMs + 60_000),
    ...accountIds.map((accountId) =>
      env.APP_DB.prepare(
        "INSERT INTO account_match_history(account_id,match_id,mode,started_at_ms,game) VALUES(?,?,?,?,?)",
      ).bind(accountId, id, "singles", startedAtMs, game),
    ),
  ]);
}
const player = async () => (await accountFixture()).id;

test("直近7日の局数で並べ、1位が3局以上で単独のときだけ「いま人気」にする", async () => {
  futureNow(1000);
  expect(await readGamePopularity(env.APP_DB, now)).toEqual({
    ranking: ["four-reversi", "four-shogi", "reversi", "shogi", "gomoku", "four-gomoku"],
    popularGameId: null,
  });
  const test = await player();
  await env.APP_DB.prepare("UPDATE user SET isTestUser=1 WHERE id=?").bind(test).run();
  for (let i = 0; i < 2; i++) await match("gomoku", []);
  await match("shogi", []);
  await match("shogi", [], now - 8 * dayMs);
  for (let i = 0; i < 5; i++) await match("shogi", [test]);
  expect(await readGamePopularity(env.APP_DB, now)).toEqual({
    ranking: ["gomoku", "shogi", "four-reversi", "four-shogi", "reversi", "four-gomoku"],
    popularGameId: null,
  });
  await match("gomoku", []);
  expect((await readGamePopularity(env.APP_DB, now)).popularGameId).toBe("gomoku");
  await match("shogi", []);
  await match("shogi", []);
  expect((await readGamePopularity(env.APP_DB, now)).popularGameId).toBeNull();
});

test("いちばん遊んだゲームの仲間がよく遊ぶ、まだ遊んでいないゲームを1つ勧める", async () => {
  futureNow(2000);
  const viewer = await player();
  expect(await readRecommendation(env.APP_DB, viewer, now)).toBeNull();
  await match("four-shogi", [viewer]);
  await match("four-shogi", [viewer]);
  await match("reversi", [viewer]);
  const [a, b, c, d] = await Promise.all([player(), player(), player(), player()]);
  for (const id of [a, b, c, d]) await match("four-shogi", [id]);
  await match("gomoku", [a]);
  expect(await readRecommendation(env.APP_DB, viewer, now)).toBeNull();
  await match("gomoku", [b]);
  for (const id of [a, b, c]) await match("reversi", [id]);
  await match("shogi", [c, d], now - 100 * dayMs);
  expect(await readRecommendation(env.APP_DB, viewer, now)).toEqual({
    gameId: "gomoku",
    basedOn: "four-shogi",
  });
  await env.APP_DB.prepare("UPDATE user SET isTestUser=1 WHERE id=?").bind(b).run();
  expect(await readRecommendation(env.APP_DB, viewer, now)).toBeNull();
});

test("全ゲームを遊んだ人には勧めない", async () => {
  futureNow(3000);
  const viewer = await player();
  for (const game of [
    "four-reversi",
    "four-shogi",
    "reversi",
    "shogi",
    "gomoku",
    "four-gomoku",
  ] as const)
    await match(game, [viewer]);
  expect(await readRecommendation(env.APP_DB, viewer, now)).toBeNull();
});

test("GET /lobby/games は未ログインでも読め、本人の★とおすすめの形で返す", async () => {
  now = Date.now();
  const anonymous = await request("/lobby/games", { headers: { Origin: origin } });
  expect(anonymous.status).toBe(200);
  expect(anonymous.headers.get("Cache-Control")).toBe("no-store");
  const read = lobbyGamesSchema.parse(await anonymous.json());
  expect(read).toMatchObject({ recommendation: null, favorites: [] });
  expect([...read.ranking].sort()).toEqual([...gameIds].sort());
  const user = await accountFixture();
  await request("/account/game-favorites/shogi", { method: "PUT", headers: user.headers });
  await match("reversi", [user.id]);
  const response = await request("/lobby/games", { headers: { Cookie: user.cookie } });
  const games = lobbyGamesSchema.parse(await response.json());
  expect(games.favorites).toEqual(["shogi"]);
  expect(games.recommendation?.basedOn ?? "reversi").toBe("reversi");
  expect(games.recommendation?.gameId).not.toBe("reversi");
});
