import type { GomokuLastRound, ReversiLastRound } from "@tetraboard/protocol";
import { colorNames } from "#lib/board/stonePresentation.ts";
import { formatClock, standingReasons } from "./presentation.ts";

export function timeSummary(clock: GomokuLastRound["settings"]["timeControl"]) {
  return (
    "・持ち時間：" + formatClock(clock.mainTimeMs) + "・秒読み：" + formatClock(clock.byoyomiMs)
  );
}
export function reversiSummary(match: Pick<ReversiLastRound, "game">) {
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

export function gomokuSummary(
  match: Pick<GomokuLastRound, "game" | "settings" | "replay">,
  showTimeControl: boolean,
) {
  const time = showTimeControl ? timeSummary(match.settings.timeControl) : "";
  const last = match.replay.steps.at(-1)?.action;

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
}
export function stoneResult(round: GomokuLastRound | ReversiLastRound, showTimeControl = true) {
  const { winner, stoneCounts } = round.game.result;
  const rows = [...round.players]
    .sort((a, b) => Number(b.color === winner) - Number(a.color === winner))
    .map((player) => ({
      player: {
        ...player,
        appearance: player.appearance ?? { kind: "human" as const, avatarUrl: null },
      },
      color: player.color,
      count: stoneCounts[player.color],
      label: winner === null ? "引き分け" : winner === player.color ? "勝利" : "敗北",
    }));
  return {
    groups: [{ rows }],
    ...("settings" in round ? gomokuSummary(round, showTimeControl) : reversiSummary(round)),
  };
}
