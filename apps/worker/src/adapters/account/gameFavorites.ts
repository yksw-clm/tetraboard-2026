import { gameIds, type GameId } from "@tetraboard/protocol";
import { accountNotDeletedSql } from "../../db/deletionGuard";

const writeLimitPerMinute = 60;

export async function readGameFavorites(db: D1Database, accountId: string): Promise<GameId[]> {
  const { results } = await db
    .prepare("SELECT game FROM account_game_favorites WHERE account_id=?")
    .bind(accountId)
    .all<{ game: string }>();
  const saved = new Set(results.map((row) => row.game));
  return gameIds.filter((game) => saved.has(game));
}

export async function addGameFavorite(db: D1Database, accountId: string, game: GameId) {
  await db
    .prepare(`INSERT OR IGNORE INTO account_game_favorites(account_id,game,created_at_ms)
      SELECT ?1,?2,?3 WHERE ${accountNotDeletedSql("?1")}`)
    .bind(accountId, game, Date.now())
    .run();
}

export async function removeGameFavorite(db: D1Database, accountId: string, game: GameId) {
  await db
    .prepare("DELETE FROM account_game_favorites WHERE account_id=? AND game=?")
    .bind(accountId, game)
    .run();
}

// 本人ごとに 1 分あたりの書き込みを数え、上限を超えたら false を返します。
export async function allowGameFavoriteWrite(db: D1Database, accountId: string, now: number) {
  const key = `game-favorites:${accountId}`;
  const row = await db
    .prepare(`INSERT INTO rateLimit(id,key,count,lastRequest) VALUES(?1,?1,1,?2)
      ON CONFLICT(key) DO UPDATE SET count=CASE WHEN lastRequest<?3 THEN 1 ELSE count+1 END,
      lastRequest=CASE WHEN lastRequest<?3 THEN excluded.lastRequest ELSE lastRequest END
      RETURNING count`)
    .bind(key, now, now - 60_000)
    .first<{ count: number }>();
  return !row || row.count <= writeLimitPerMinute;
}

// 既存アカウントへの統合では、ゲストの★を統合先へ和集合で移します。
export function guestGameFavoriteTransferStatements(
  db: D1Database,
  guestId: string,
  targetId: string,
) {
  return [
    db
      .prepare(`INSERT OR IGNORE INTO account_game_favorites(account_id,game,created_at_ms)
        SELECT ?1,game,created_at_ms FROM account_game_favorites
        WHERE account_id=? AND ${accountNotDeletedSql("?1")}`)
      .bind(targetId, guestId),
    db.prepare("DELETE FROM account_game_favorites WHERE account_id=?").bind(guestId),
  ];
}
