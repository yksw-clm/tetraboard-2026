import type { FourGomokuLastRound, LastRound } from "@tetraboard/protocol";
import { matchShareRows, shareTeamNames } from "@tetraboard/protocol/match-sharing";
import type { ResultGroup } from "./gameResult.ts";
import { timeSummary } from "./stoneResult.ts";
import { standingReasons } from "./presentation.ts";
import { colorNames } from "#lib/board/stonePresentation.ts";

const reasons = {
  board_full: "盤面が埋まったため",
  all_passed: "全員が連続して自動パスしたため",
  last_player: "最後の1人になったため",
  team_eliminated: "チームのプレイヤーが脱落したため",
};

function summary(round: LastRound | FourGomokuLastRound, showTimeControl: boolean) {
  if ("settings" in round) {
    const result = round.game.result;
    const time = showTimeControl ? timeSummary(round.settings.timeControl) : "";
    const last = round.replay.steps.at(-1)?.action;
    if (result.mode === "singles") return { settings: "シングルス" + time };
    return {
      settings: "ダブルス" + time,
      reason:
        result.winner === null
          ? "満盤で引き分けです。"
          : shareTeamNames[result.winner] + "の勝利です。",
      detail:
        last?.type === "eliminate"
          ? colorNames[last.color] + "：" + standingReasons[last.reason]
          : undefined,
    };
  }
  const result = round.game.result;
  const totals = result.mode === "doubles" ? result.teamTotals : null;
  return {
    reason: "終局理由：" + reasons[result.reason],
    detail: totals
      ? "黒・赤チーム " + totals["black-red"] + "石、白・青チーム " + totals["white-blue"] + "石"
      : undefined,
  };
}

export function fourStoneResult(round: LastRound | FourGomokuLastRound, showTimeControl = false) {
  const gomoku = "settings" in round;
  const game: "four-gomoku" | "four-reversi" = gomoku ? "four-gomoku" : "four-reversi";
  const rows = matchShareRows({
    id: round.replay?.id ?? "",
    settings: { game },
    participants: round.players,
    game: round.game,
  });
  const result = round.game.result;
  if (gomoku || result.mode === "singles") {
    const order = !gomoku && result.mode === "singles" ? result.standings : round.players;
    const position = (marker: string) => order.findIndex((p) => p.color === marker);
    rows.sort(
      (a, b) =>
        (a.rank ?? Number(!a.winner)) - (b.rank ?? Number(!b.winner)) ||
        position(a.marker) - position(b.marker),
    );
  }
  const groups = new Map<string, ResultGroup>();
  for (const row of rows) {
    const player = round.players.find((p) => p.id === row.id)!;
    const team = gomoku ? undefined : row.team;
    const group = groups.get(team ?? "") ?? {
      heading: team ? shareTeamNames[team] + "：" + row.label : undefined,
      rows: [] as ResultGroup["rows"],
    };
    const standing = gomoku
      ? round.game.standings.find((s) => s.color === player.color)
      : undefined;
    group.rows.push({
      player: { ...player, appearance: player.appearance ?? { kind: "human", avatarUrl: null } },
      color: player.color,
      count: row.count,
      rank: row.rank,
      label: row.label,
      detail: standing ? standingReasons[standing.reason] : undefined,
    });
    groups.set(team ?? "", group);
  }
  return { game, groups: [...groups.values()], ...summary(round, showTimeControl) };
}
