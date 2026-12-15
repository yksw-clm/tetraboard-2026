import type { ShogiLastRound } from "@tetraboard/protocol";
import { impassePoints } from "@tetraboard/shogi";
import { shogiEliminationLabels } from "./presentation.ts";

export const shogiReasons = {
  ...shogiEliminationLabels,
  perpetual_check: "連続王手の千日手",
  impasse: "持将棋",
  invalid_declaration: "入玉宣言の条件不成立",
  repetition: "千日手",
  declaration: "入玉宣言",
  move_limit: "500手の上限",
};

export function shogiResult({ game, players }: ShogiLastRound) {
  const { winner, reason } = game.result;
  const rows = [...players]
    .sort((a, b) => Number(b.side === winner) - Number(a.side === winner))
    .map((player) => ({
      player: {
        ...player,
        appearance: player.appearance ?? { kind: "human" as const, avatarUrl: null },
      },
      label: winner === null ? "引き分け" : winner === player.side ? "勝利" : "敗北",
      detail: reason === "impasse" ? impassePoints(game, player.side) + "点" : undefined,
    }));
  return { groups: [{ rows }], reason: shogiReasons[reason] };
}
