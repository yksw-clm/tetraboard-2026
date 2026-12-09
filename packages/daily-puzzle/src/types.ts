import type { FourGomokuTypes } from "@tetraboard/four-gomoku/rules";
import type { FourReversiTypes } from "@tetraboard/four-reversi/rules";
import type { FourShogiAction } from "@tetraboard/four-shogi";
import type { FourShogiTypes } from "@tetraboard/four-shogi/rules";
import type { GomokuTypes } from "@tetraboard/gomoku/rules";
import type { ReversiTypes } from "@tetraboard/reversi/rules";
import type { ShogiAction } from "@tetraboard/shogi";
import type { ShogiTypes } from "@tetraboard/shogi/rules";

type PuzzleGames = {
  shogi: Pick<ShogiTypes, "state" | "seat"> & { action: ShogiAction };
  "four-shogi": Pick<FourShogiTypes, "state" | "seat"> & { action: FourShogiAction };
  reversi: Pick<ReversiTypes, "state" | "seat" | "action">;
  "four-reversi": Pick<FourReversiTypes, "state" | "seat" | "action">;
  gomoku: Pick<GomokuTypes, "state" | "seat" | "action">;
  "four-gomoku": Pick<FourGomokuTypes, "state" | "seat" | "action">;
};

export type DailyPuzzleGameId = keyof PuzzleGames;
export type PuzzleState<Game extends DailyPuzzleGameId> = PuzzleGames[Game]["state"];
export type PuzzleSeat<Game extends DailyPuzzleGameId> = PuzzleGames[Game]["seat"];
export type PuzzleAction<Game extends DailyPuzzleGameId> = PuzzleGames[Game]["action"];

export type PuzzleBranch<Action> = {
  move: Action;
  replies: readonly Action[];
  next: readonly PuzzleBranch<Action>[];
};

export type DailyPuzzle<Game extends DailyPuzzleGameId = DailyPuzzleGameId> = {
  [Id in Game]: {
    game: Id;
    initialState: PuzzleState<Id>;
    seat: PuzzleSeat<Id>;
    prompt: string;
    explanation: string;
    solution: readonly PuzzleBranch<PuzzleAction<Id>>[];
  };
}[Game];

export type PuzzleProgress<Game extends DailyPuzzleGameId = DailyPuzzleGameId> = {
  state: PuzzleState<Game>;
  branches: readonly PuzzleBranch<PuzzleAction<Game>>[];
};

export type PuzzleReply<Game extends DailyPuzzleGameId = DailyPuzzleGameId> = {
  seat: PuzzleSeat<Game>;
  action: PuzzleAction<Game>;
  state: PuzzleState<Game>;
};

export type PuzzleMoveResult<Game extends DailyPuzzleGameId = DailyPuzzleGameId> =
  | { type: "illegal"; reason: string }
  | {
      type: "continue";
      state: PuzzleState<Game>;
      replies: readonly PuzzleReply<Game>[];
      progress: PuzzleProgress<Game>;
    }
  | { type: "solved"; state: PuzzleState<Game>; replies: readonly PuzzleReply<Game>[] }
  | { type: "wrong"; state: PuzzleState<Game>; progress: PuzzleProgress<Game> };

export type PuzzleValidationResult =
  | { ok: true }
  | { ok: false; path: readonly number[]; reason: string };
