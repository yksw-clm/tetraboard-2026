import { playerTournamentWinsPageSize } from "@tetraboard/protocol";

// 続きのページも大会側の公開番号から走査せず、本人の有効なエントリーから照会します。
const eligibleWins = `FROM tournament_entries e
  CROSS JOIN tournament_scores s ON s.entry_id=e.id AND s.tournament_key=e.tournament_key
  CROSS JOIN tournaments t ON t.key=e.tournament_key
  WHERE e.account_id=? AND e.deleted=0 AND s.final_rank=1 AND s.games>0
    AND t.published=1 AND t.public_id IS NOT NULL AND t.finalized_at_ms IS NOT NULL`;

export const playerTournamentWinsCountSql = `SELECT COUNT(*) AS count ${eligibleWins}`;

export function playerTournamentWinsHistorySql(hasCursor: boolean) {
  return `SELECT t.public_id AS id, t.name, t.starts_at_ms AS startsAtMs ${eligibleWins}
    ${hasCursor ? "AND t.public_id<?" : ""}
    ORDER BY t.public_id DESC LIMIT ${playerTournamentWinsPageSize + 1}`;
}
