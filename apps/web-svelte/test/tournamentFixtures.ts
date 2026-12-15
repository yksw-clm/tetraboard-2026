import type { TournamentStanding, TournamentDetail, TournamentStage } from "@tetraboard/protocol";

export const winner: TournamentStanding = {
  rank: 1,
  name: "優勝者",
  username: "winner",
  avatarUrl: null,
  pointsUnits: 21,
  games: 1,
  first: 1,
  second: 0,
  third: 0,
  fourth: 0,
  knockouts: 2,
  rankSum: 1,
};
export function detail(status: TournamentStage): TournamentDetail {
  return {
    tournament: {
      id: 7,
      ruleVersion: 1,
      name: "冬の大会",
      description: "大会の紹介",
      rulesDescription: "独自ルール",
      startsAtMs: 1797129000000,
      endsAtMs: 1797132600000,
      entryCount: 12,
      playingCount: 2,
      pendingCount: 1,
      waitingCount: 0,
      completedCount: 1,
      status,
      finalizedAtMs: status === "finished" ? 1797132700000 : null,
    },
    standings: [winner],
    self: null,
    nextCursor: null,
    nextTournament: null,
  };
}
