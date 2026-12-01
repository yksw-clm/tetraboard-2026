import { playerTournamentWinsPageSize } from "@tetraboard/protocol";
import {
  playerTournamentWinsCountSql,
  playerTournamentWinsHistorySql,
} from "./playerTournamentWinsSql";

export async function countPlayerTournamentWins(db: D1Database, accountId: string) {
  const count = await db
    .prepare(playerTournamentWinsCountSql)
    .bind(accountId)
    .first<number>("count");
  if (count === null) throw new Error("Tournament wins count is missing");
  return { count };
}

export async function readPlayerTournamentWins(db: D1Database, accountId: string, cursor?: number) {
  const query = db.prepare(playerTournamentWinsHistorySql(cursor !== undefined));
  const { results } = await (
    cursor === undefined ? query.bind(accountId) : query.bind(accountId, cursor)
  ).all<{ id: number; name: string; startsAtMs: number }>();
  const items = results.slice(0, playerTournamentWinsPageSize);
  const nextCursor = results.length > items.length ? items.at(-1)!.id : null;
  return { items, nextCursor };
}
