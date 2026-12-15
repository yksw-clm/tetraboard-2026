import type { Color, FourReversiState } from "@tetraboard/four-reversi";
import type { Side } from "@tetraboard/four-shogi";
import type { Standing } from "@tetraboard/four-gomoku";
import type { FourShogiPublicState, FourReversiMatchDetail } from "@tetraboard/protocol";

export function formatClock(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export const standingReasons: Record<Standing["reason"], string> = {
  five: "五連完成",
  resigned: "投了",
  left: "退室",
  timeout: "時間切れ",
  disconnected: "通信切れ",
  last_player: "最後の1人",
  board_full: "満盤・引き分け",
};

export const eliminationLabels = {
  resigned: "投了",
  left: "退室",
  timeout: "時間切れ",
  disconnected: "通信切れ",
} as const;

export function replayPlayerDetails(
  game: FourReversiState,
  color: Color,
  eliminations: FourReversiMatchDetail["eliminations"],
) {
  const index = game.eliminatedColors.indexOf(color);
  const eliminated = index >= 0;
  const reason = eliminated
    ? eliminations.find((entry) => entry.color === color)?.reason
    : undefined;
  let rank: { rank: number; label: string } | null = null;
  if (game.mode === "singles") {
    const standing =
      game.status === "finished" && game.result.mode === "singles"
        ? game.result.standings.find((entry) => entry.color === color)
        : null;
    const position = standing?.rank ?? (eliminated ? 4 - index : null);
    if (position !== null)
      rank = {
        rank: position,
        label: `${position}位${reason ? `（${eliminationLabels[reason]}）` : ""}`,
      };
  } else if (eliminated) {
    rank = { rank: 4, label: `脱落${reason ? `（${eliminationLabels[reason]}）` : ""}` };
  }
  return {
    count: eliminated ? null : game.board.flat().filter((cell) => cell === color).length,
    rank,
  };
}

export const shogiEliminationLabels = {
  resigned: "投了",
  left: "退室",
  timeout: "時間切れ",
  disconnected: "通信切れ",
  checkmate: "詰み",
  no_legal_actions: "合法手なし",
} as const;

export function shogiPlayerRank(game: FourShogiPublicState, side: Side) {
  const elimination = game.eliminations.find((entry) => entry.side === side);
  const standing =
    game.status === "finished" && game.result.mode === "singles"
      ? game.result.standings.find((entry) => entry.side === side)
      : null;
  const rank = standing?.rank ?? elimination?.rank;
  if (rank != null)
    return {
      rank,
      label: `${rank}位${elimination ? `（${shogiEliminationLabels[elimination.reason]}）` : ""}`,
    };
  if (elimination)
    return { rank: 4, label: `脱落（${shogiEliminationLabels[elimination.reason]}）` };
  return null;
}
