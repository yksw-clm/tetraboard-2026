import { fourStoneResult } from "./fourStoneResult.ts";
import { gomokuSummary, reversiSummary } from "./stoneResult.ts";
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
import { shogiEliminationLabels } from "./presentation.ts";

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

type OtherMatch = Exclude<ReplayMatch, { settings: { game: "four-gomoku" | "four-reversi" } }>;
function summary(match: OtherMatch): { reason?: string; settings?: string; detail?: string } {
  if (isShogiMatch(match)) return { reason: shogiReasons[match.game.result.reason] };
  if (isReversiMatch(match)) return reversiSummary(match);
  if (isGomokuMatch(match)) return gomokuSummary(match, true);
  return { reason: "終局理由：" + endReasons[match.game.result.reason] };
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
  if (isFourGomokuMatch(match) || isFourReversiMatch(match)) {
    const participants = match.participants.map((p, i) => ({ ...players[i]!, color: p.color }));
    return isFourGomokuMatch(match)
      ? fourStoneResult(
          {
            game: match.game,
            settings: match.settings,
            replay: match.replay,
            players: participants,
          },
          true,
        )
      : fourStoneResult({ game: match.game, replay: match.replay, players: participants }, true);
  }
  const groups = new Map<string, ResultGroup>();
  const game = match.settings.game;
  const rows = matchShareRows(match);
  // 同順位は結果の並び、二人対局は参加者の並びを保つ。
  const result = match.game.result;
  const order =
    "standings" in result
      ? result.standings.map((s) => s.side)
      : match.participants.map((p) => ("side" in p ? p.side : p.color));
  if (!rows[0]?.team) {
    const position = (marker: string) => order.findIndex((m) => m === marker);
    rows.sort(
      (a, b) =>
        (a.rank ?? Number(!a.winner)) - (b.rank ?? Number(!b.winner)) ||
        position(a.marker) - position(b.marker),
    );
  }
  for (const row of rows) {
    const team = row.team;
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
    if (isShogiMatch(match) && match.game.result.reason === "impasse") {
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
