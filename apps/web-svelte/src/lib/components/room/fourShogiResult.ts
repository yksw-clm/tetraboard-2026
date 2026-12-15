import type { FourShogiLastRound } from "@tetraboard/protocol";
import type { Side } from "@tetraboard/four-shogi";
import { shogiSideNames } from "@tetraboard/shogi-ui/presentation";
import type { ResultRow } from "./gameResult.ts";

export const endReasons = {
  last_player: "最後の1人になったため",
  no_survivors: "全員が脱落したため",
  no_humans: "人間のプレイヤーがいなくなったため",
  repetition: "千日手のため",
  agreement: "全員の合意による引き分け",
  team_eliminated: "チームのプレイヤーが脱落したため",
  simultaneous_mate: "両チームが同時に詰んだため",
};

export function fourShogiResult(
  { game, players }: FourShogiLastRound,
  targets: Record<Side, Side[]>,
) {
  const { result } = game;
  const reason = "終局理由：" + endReasons[result.reason];
  function player(side: Side) {
    const entry = players.find((p) => p.side === side)!;
    return {
      ...entry,
      appearance: entry.appearance ?? { kind: "human" as const, avatarUrl: null },
    };
  }
  function row(side: Side, rank?: number): ResultRow {
    return {
      player: player(side),
      label: "",
      side: shogiSideNames[side],
      rank,
      targets: targets[side].map(player),
    };
  }
  if (result.mode === "singles")
    return { reason, groups: [{ rows: result.standings.map((s) => row(s.side, s.rank)) }] };
  const teams = [
    { id: "south-north", name: "南・北チーム", rows: [row("south"), row("north")] },
    { id: "west-east", name: "西・東チーム", rows: [row("west"), row("east")] },
  ];
  if (result.winner === "west-east") teams.reverse();
  return {
    reason,
    groups: teams.map(({ id, name, rows }) => ({
      heading:
        name +
        "：" +
        (result.winner === null ? "引き分け" : result.winner === id ? "勝利" : "敗北"),
      rows,
    })),
  };
}
