import { fourGomokuRules } from "@tetraboard/four-gomoku/rules";
import { fourReversiRules } from "@tetraboard/four-reversi/rules";
import { fourShogiRules } from "@tetraboard/four-shogi/rules";
import { gomokuRules } from "@tetraboard/gomoku/rules";
import { reversiRules } from "@tetraboard/reversi/rules";
import { shogiRules } from "@tetraboard/shogi/rules";
import type { DailyPuzzleGameId, PuzzleAction, PuzzleSeat, PuzzleState } from "./types";

export type DailyPuzzleGameRules<Game extends DailyPuzzleGameId> = {
  getTurn: (state: PuzzleState<Game>) => PuzzleSeat<Game> | null;
  play: (state: PuzzleState<Game>, action: PuzzleAction<Game>) => PlayResult<PuzzleState<Game>>;
  actionKey: (action: PuzzleAction<Game>) => string;
};

type PlayResult<State> = { ok: true; state: State } | { ok: false; reason: string };

function createRules<Game extends DailyPuzzleGameId>(
  rules: {
    getTurn: DailyPuzzleGameRules<Game>["getTurn"];
    applyAction: (
      state: PuzzleState<Game>,
      seat: PuzzleSeat<Game>,
      action: PuzzleAction<Game>,
    ) => { ok: true; state: PuzzleState<Game> } | { ok: false; reason: { type: string } };
  },
  actionKey: DailyPuzzleGameRules<Game>["actionKey"],
): DailyPuzzleGameRules<Game> {
  return {
    getTurn: rules.getTurn,
    play(state, action) {
      const turn = rules.getTurn(state);
      if (turn === null) return { ok: false, reason: "game_finished" };
      const result = rules.applyAction(state, turn, action);
      if (!result.ok) return { ok: false, reason: result.reason.type };
      return { ok: true, state: result.state };
    },
    actionKey,
  };
}

function shogiActionKey(action: PuzzleAction<"shogi" | "four-shogi">): string {
  if (action.type === "dropPiece") return `drop:${action.pieceKind}:${action.to.x},${action.to.y}`;
  return `move:${action.from.x},${action.from.y}:${action.to.x},${action.to.y}:${action.promote}`;
}

function placementActionKey({ position }: PuzzleAction<"reversi">): string {
  return `${position.x},${position.y}`;
}

export const dailyPuzzleRules: { [Game in DailyPuzzleGameId]: DailyPuzzleGameRules<Game> } = {
  shogi: createRules<"shogi">(shogiRules, shogiActionKey),
  "four-shogi": createRules<"four-shogi">(fourShogiRules, shogiActionKey),
  reversi: createRules<"reversi">(reversiRules, placementActionKey),
  "four-reversi": createRules<"four-reversi">(fourReversiRules, placementActionKey),
  gomoku: createRules<"gomoku">(gomokuRules, placementActionKey),
  "four-gomoku": createRules<"four-gomoku">(fourGomokuRules, placementActionKey),
};
