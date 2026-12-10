import {
  checkPuzzleMove,
  dailyPuzzleGameIds,
  dailyPuzzleRules,
  startPuzzle,
  validatePuzzle,
  type DailyPuzzle,
  type DailyPuzzleGameId,
  type PuzzleAction,
  type PuzzleProgress,
  type PuzzleState,
} from "@tetraboard/daily-puzzle";
import type { DailyPuzzleResponse } from "@tetraboard/protocol/daily-puzzles";

export type DailyPuzzleBoardProps<Game extends DailyPuzzleGameId> = {
  puzzle: DailyPuzzle<Game>;
  state: PuzzleState<Game>;
  canPlay: boolean;
  onMove: (action: PuzzleAction<Game>) => boolean;
};

export function validateDailyPuzzleRound({
  puzzles,
}: DailyPuzzleResponse): Map<DailyPuzzleGameId, DailyPuzzle> {
  if (puzzles.length !== dailyPuzzleGameIds.length) throw new Error("Invalid daily puzzle");
  const byGame = new Map<DailyPuzzleGameId, DailyPuzzle>();
  for (const { game, puzzle } of puzzles) {
    const data = puzzle as DailyPuzzle | null;
    if (
      !dailyPuzzleGameIds.includes(game) ||
      data?.game !== game ||
      byGame.has(game) ||
      typeof data.prompt !== "string" ||
      typeof data.explanation !== "string" ||
      !Array.isArray(data.solution) ||
      data.initialState?.status !== "playing" ||
      !validatePuzzle(data).ok
    ) {
      throw new Error("Invalid daily puzzle");
    }
    byGame.set(game, data);
  }
  return byGame;
}

export function immediatePuzzleState<Game extends DailyPuzzleGameId>(
  puzzle: DailyPuzzle<Game>,
  progress: PuzzleProgress<Game>,
  move: PuzzleAction<Game>,
) {
  const played = dailyPuzzleRules[puzzle.game].play(progress.state, move);
  if (!played.ok) throw new Error(played.reason);
  return played.state;
}

export function dailyPuzzleAnswer<Game extends DailyPuzzleGameId>(puzzle: DailyPuzzle<Game>) {
  let progress = startPuzzle(puzzle);
  const states = [progress.state];
  for (;;) {
    const move = progress.branches[0].move;
    const played = checkPuzzleMove(puzzle, progress, move);
    if (played.type !== "continue" && played.type !== "solved")
      throw new Error("Invalid daily puzzle answer");
    const playedState =
      played.type === "solved" && played.replies.length > 0
        ? immediatePuzzleState(puzzle, progress, move)
        : played.state;
    states.push(playedState, ...played.replies.map(({ state }) => state));
    if (played.type === "solved") return states;
    progress = played.progress;
  }
}
