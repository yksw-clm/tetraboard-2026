import { Hono } from "hono";
import { gameFavoritesResponseSchema, isGameId } from "@tetraboard/protocol";
import { accountIdentity, type StoredProfile } from "../adapters/account/auth";
import {
  addGameFavorite,
  allowGameFavoriteWrite,
  readGameFavorites,
  removeGameFavorite,
} from "../adapters/account/gameFavorites";

type GameFavoriteBindings = { Bindings: Env; Variables: { user: StoredProfile } };

// ★（ゲームのお気に入り）。登録者とゲストのどちらも使えます。本人がいなければ 401 を返し、
// ゲストの作成やログインは画面が受け持ちます。
export const gameFavoriteRoutes = new Hono<GameFavoriteBindings>();
for (const path of ["/account/game-favorites", "/account/game-favorites/*"]) {
  gameFavoriteRoutes.use(path, async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (c.req.method !== "GET" && c.req.header("Origin") !== c.env.APP_ORIGIN)
      return c.json({ message: "操作元を確認できません。ページを開き直してください。" }, 403);
    const user = await accountIdentity(c.req.raw, c.env);
    if (!user)
      return c.json({ error: "identity_required", message: "ログインしてください。" }, 401);
    c.set("user", user);
    await next();
  });
}

gameFavoriteRoutes.onError((_error, c) => {
  console.error("Game favorite request failed");
  return c.json({ message: "お気に入りを処理できませんでした。" }, 503);
});

async function favoritesResponse(db: D1Database, accountId: string) {
  return gameFavoritesResponseSchema.parse({ games: await readGameFavorites(db, accountId) });
}

gameFavoriteRoutes.get("/account/game-favorites", async (c) =>
  c.json(await favoritesResponse(c.env.APP_DB, c.get("user").id)),
);

gameFavoriteRoutes.on(["PUT", "DELETE"], "/account/game-favorites/:gameId", async (c) => {
  const game = c.req.param("gameId");
  if (!isGameId(game)) return c.json({ message: "ゲームの指定が正しくありません。" }, 404);
  const db = c.env.APP_DB;
  const accountId = c.get("user").id;
  if (!(await allowGameFavoriteWrite(db, accountId, Date.now())))
    return c.json({ message: "変更が多すぎます。1分ほど待ってください。" }, 429);
  if (c.req.method === "PUT") await addGameFavorite(db, accountId, game);
  else await removeGameFavorite(db, accountId, game);
  return c.json(await favoritesResponse(db, accountId));
});
