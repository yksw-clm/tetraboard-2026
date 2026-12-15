import {
  cpuPlayerAppearance,
  isFourGomokuMatch,
  isGomokuMatch,
  isReversiMatch,
  isShogiMatch,
  isFourReversiMatch,
  type PlayerAppearance,
  type PlayerProfileTarget,
  type ReplayMatch,
} from "@tetraboard/protocol";
import { matchShareRows, shareTeamNames } from "@tetraboard/protocol/match-sharing";
import type { Side } from "@tetraboard/four-shogi";
import type { Color } from "@tetraboard/four-reversi";
import { impassePoints } from "@tetraboard/shogi";
import { colorNames } from "#lib/board/stonePresentation.ts";
import { formatClock, shogiEliminationLabels, standingReasons } from "./presentation.ts";

const shogiReasons = {
  ...shogiEliminationLabels,
  perpetual_check: "連続王手の千日手",
  impasse: "持将棋",
  invalid_declaration: "入玉宣言の条件不成立",
  repetition: "千日手",
  declaration: "入玉宣言",
  move_limit: "500手の上限",
};
const endReasons = {
  board_full: "盤面が埋まったため",
  all_passed: "全員が連続して自動パスしたため",
  last_player: "最後の1人になったため",
  no_survivors: "全員が脱落したため",
  no_humans: "人間のプレイヤーがいなくなったため",
  repetition: "千日手のため",
  agreement: "全員の合意による引き分け",
  team_eliminated: "チームのプレイヤーが脱落したため",
  simultaneous_mate: "両チームが同時に詰んだため",
};

export type Participant = {
  id: string;
  name: string;
  appearance: PlayerAppearance;
  target?: PlayerProfileTarget;
};
export type ResultRow = {
  player: Participant;
  label: string;
  rank?: number;
  color?: Color;
  side?: string;
  count?: number | null;
  detail?: string;
  targets?: Participant[];
};
export type ResultGroup = { heading?: string; rows: ResultRow[] };

function summary(match: ReplayMatch): { reason?: string; settings?: string; detail?: string } {
  if (isShogiMatch(match)) return { reason: shogiReasons[match.game.result.reason] };
  if (isReversiMatch(match)) {
    const { reason } = match.game.result;
    return {
      reason:
        reason === "board_full"
          ? "盤が埋まりました。"
          : reason === "all_passed"
            ? "双方が石を置けなくなりました。"
            : "投了・退室・時間切れ・通信切れにより終局しました。",
    };
  }
  if (isGomokuMatch(match) || isFourGomokuMatch(match)) {
    const clock = match.settings.timeControl;
    const time =
      "・持ち時間：" + formatClock(clock.mainTimeMs) + "・秒読み：" + formatClock(clock.byoyomiMs);
    const last = match.replay.steps.at(-1)?.action;
    if (isGomokuMatch(match))
      return {
        settings: "禁手ルール：" + (match.settings.forbiddenRules ? "ON" : "OFF") + time,
        reason: {
          five: "五連が成立しました。",
          board_full: "満盤で引き分けです。",
          no_legal_moves: "黒の合法手なし：白の勝ちです。",
          last_player:
            last?.type === "eliminate"
              ? colorNames[last.color] + " " + standingReasons[last.reason]
              : "外部敗北",
        }[match.game.result.reason],
      };
    const result = match.game.result;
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
  const totals =
    isFourReversiMatch(match) && match.game.result.mode === "doubles"
      ? match.game.result.teamTotals
      : null;
  return {
    reason: "終局理由：" + endReasons[match.game.result.reason],
    detail: totals
      ? "黒・赤チーム " + totals["black-red"] + "石、白・青チーム " + totals["white-blue"] + "石"
      : undefined,
  };
}

export function matchResult(match: ReplayMatch, targets?: Record<Side, Side[]>) {
  const players = match.participants.map((p): Participant => ({
    id: p.id,
    name: p.name,
    appearance:
      p.kind === "cpu" ? cpuPlayerAppearance(p) : { kind: "human", avatarUrl: p.avatarUrl },
    target:
      p.kind === "human" && p.retired
        ? undefined
        : { source: "match", matchId: match.id, playerId: p.id },
  }));
  const groups = new Map<string, ResultGroup>();
  const game = match.settings.game;
  const rows = matchShareRows(match);
  // 同順位は結果の並び、二人対局と四人五目並べは参加者の並びを保つ。
  const result = match.game.result;
  const order =
    "standings" in result && game !== "four-gomoku"
      ? result.standings.map((s) => ("side" in s ? s.side : s.color))
      : match.participants.map((p) => ("side" in p ? p.side : p.color));
  if (!rows[0]?.team || game === "four-gomoku") {
    const position = (marker: string) => order.findIndex((m) => m === marker);
    rows.sort(
      (a, b) =>
        (a.rank ?? Number(!a.winner)) - (b.rank ?? Number(!b.winner)) ||
        position(a.marker) - position(b.marker),
    );
  }
  for (const row of rows) {
    const team = game === "four-gomoku" ? undefined : row.team;
    const key = team ?? "";
    const group = groups.get(key) ?? {
      heading: team ? shareTeamNames[team] + "：" + row.label : undefined,
      rows: [] as ResultRow[],
    };
    const p = match.participants.find((p) => p.id === row.id)!;
    const entry: ResultRow = {
      player: players.find((player) => player.id === p.id)!,
      label: row.label,
      rank: row.rank,
      count: row.count,
    };
    if ("color" in p) entry.color = p.color;
    if (isFourGomokuMatch(match)) {
      const standing = match.game.standings.find((s) => s.color === row.marker);
      if (standing) entry.detail = standingReasons[standing.reason];
    } else if (isShogiMatch(match) && match.game.result.reason === "impasse") {
      const player = match.participants.find((player) => player.id === p.id)!;
      entry.detail = impassePoints(match.game, player.side) + "点";
    } else if ("side" in p && targets) {
      entry.side = row.markerLabel;
      entry.targets = targets[p.side].map((side) => {
        const id = match.participants.find((other) => "side" in other && other.side === side)!.id;
        return players.find((player) => player.id === id)!;
      });
    }
    group.rows.push(entry);
    groups.set(key, group);
  }
  return { game, groups: [...groups.values()], ...summary(match) };
}
