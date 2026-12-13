import { gameIds, type GameId } from "@tetraboard/protocol";
import { deletedAccountExistsSql } from "../../db/deletionGuard";

const dayMs = 24 * 60 * 60 * 1000;
export const popularityWindowMs = 7 * dayMs;
export const coPlayWindowMs = 90 * dayMs;
export const minPopularMatches = 3;
export const minCoPlayers = 2;

type GameCount = { game: string; count: number };

function countsByGame(rows: GameCount[]) {
  return new Map(
    rows
      .filter((row) => (gameIds as readonly string[]).includes(row.game))
      .map((row) => [row.game as GameId, row.count]),
  );
}

// 多い順。同数は共通のゲームの並び順です。
function rankGames(counts: Map<GameId, number>, games: readonly GameId[] = gameIds) {
  return [...games].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
}

// テスト用ユーザーだけの対局は数えません（KPI の完了対局と同じ除外）。
export async function readGamePopularity(db: D1Database, nowMs: number) {
  const { results } = await db
    .prepare(`SELECT m.game AS game, COUNT(*) AS count FROM matches m
      WHERE m.started_at_ms >= ? AND m.started_at_ms <= ?
      AND NOT (EXISTS (SELECT 1 FROM account_match_history h WHERE h.match_id=m.id)
        AND NOT EXISTS (SELECT 1 FROM account_match_history h LEFT JOIN user u ON u.id=h.account_id
          WHERE h.match_id=m.id AND COALESCE(u.isTestUser,0)=0))
      GROUP BY m.game`)
    .bind(nowMs - popularityWindowMs, nowMs)
    .all<GameCount>();
  const counts = countsByGame(results);
  const ranking = rankGames(counts);
  const [first, second] = ranking.map((game) => counts.get(game) ?? 0);
  const popularGameId =
    first !== undefined && first >= minPopularMatches && first !== second ? ranking[0]! : null;
  return { ranking, popularGameId };
}

export async function readRecommendation(db: D1Database, accountId: string, nowMs: number) {
  const { results: own } = await db
    .prepare(
      "SELECT game, COUNT(*) AS count FROM account_match_history WHERE account_id=? GROUP BY game",
    )
    .bind(accountId)
    .all<GameCount>();
  const played = countsByGame(own);
  if (played.size === 0 || played.size === gameIds.length) return null;
  const basedOn = rankGames(played, [...played.keys()])[0]!;
  const { results } = await db
    .prepare(`WITH based_players AS (
        SELECT DISTINCT h.account_id FROM account_match_history h JOIN user u ON u.id=h.account_id
        WHERE h.game=?1 AND h.started_at_ms>=?2 AND h.account_id<>?3 AND COALESCE(u.isTestUser,0)=0
          AND NOT ${deletedAccountExistsSql("h.account_id")})
      SELECT h.game AS game, COUNT(DISTINCT h.account_id) AS count
      FROM account_match_history h JOIN based_players p ON p.account_id=h.account_id
      WHERE h.game<>?1 AND h.started_at_ms>=?2 GROUP BY h.game`)
    .bind(basedOn, nowMs - coPlayWindowMs, accountId)
    .all<GameCount>();
  const coPlayers = countsByGame(results);
  const candidates = gameIds.filter(
    (game) => !played.has(game) && (coPlayers.get(game) ?? 0) >= minCoPlayers,
  );
  const gameId = rankGames(coPlayers, candidates)[0];
  return gameId ? { gameId, basedOn } : null;
}
