import { dailyPuzzleRules, type DailyPuzzleGameRules } from "./games";
import type {
  DailyPuzzle,
  DailyPuzzleGameId,
  PuzzleAction,
  PuzzleBranch,
  PuzzleMoveResult,
  PuzzleProgress,
  PuzzleReply,
  PuzzleSeat,
  PuzzleState,
  PuzzleValidationResult,
} from "./types";

export function startPuzzle<Game extends DailyPuzzleGameId>(
  puzzle: DailyPuzzle<Game>,
): PuzzleProgress<Game> {
  return { state: puzzle.initialState, branches: puzzle.solution };
}

export function checkPuzzleMove<Game extends DailyPuzzleGameId>(
  puzzle: DailyPuzzle<Game>,
  progress: PuzzleProgress<NoInfer<Game>>,
  action: PuzzleAction<NoInfer<Game>>,
): PuzzleMoveResult<Game> {
  const rules = dailyPuzzleRules[puzzle.game];
  if (rules.getTurn(progress.state) !== puzzle.seat)
    return { type: "illegal", reason: "not_your_turn" };
  const played = rules.play(progress.state, action);
  if (!played.ok) return { type: "illegal", reason: played.reason };

  const key = rules.actionKey(action);
  const branch = progress.branches.find(({ move }) => rules.actionKey(move) === key);
  if (!branch) return { type: "wrong", state: played.state, progress: startPuzzle(puzzle) };

  const responded = playReplies(rules, puzzle.seat, played.state, branch.replies);
  if (!responded.ok) throw new Error(responded.reason);
  if (branch.next.length === 0)
    return { type: "solved", state: responded.state, replies: responded.replies };
  return {
    type: "continue",
    state: played.state,
    replies: responded.replies,
    progress: { state: responded.state, branches: branch.next },
  };
}

function playReplies<Game extends DailyPuzzleGameId>(
  rules: DailyPuzzleGameRules<Game>,
  solverSeat: PuzzleSeat<Game>,
  state: PuzzleState<Game>,
  actions: readonly PuzzleAction<Game>[],
):
  | { ok: true; state: PuzzleState<Game>; replies: readonly PuzzleReply<Game>[] }
  | { ok: false; reason: string } {
  const replies: PuzzleReply<Game>[] = [];
  for (const [index, action] of actions.entries()) {
    const seat = rules.getTurn(state);
    if (seat === null) return { ok: false, reason: `replies[${index}]: game_finished` };
    if (seat === solverSeat) return { ok: false, reason: `replies[${index}]: solver_turn` };
    const played = rules.play(state, action);
    if (!played.ok) return { ok: false, reason: `replies[${index}]: ${played.reason}` };
    state = played.state;
    replies.push({ seat, action, state });
  }
  return { ok: true, state, replies };
}

export function validatePuzzle<Game extends DailyPuzzleGameId>(
  puzzle: DailyPuzzle<Game>,
): PuzzleValidationResult {
  if (puzzle.solution.length === 0) return { ok: false, path: [], reason: "empty_solution" };
  const rules = dailyPuzzleRules[puzzle.game];
  if (rules.getTurn(puzzle.initialState) !== puzzle.seat)
    return { ok: false, path: [], reason: "not_your_turn" };
  return validateBranches(rules, puzzle.seat, puzzle.initialState, puzzle.solution, []);
}

function validateBranches<Game extends DailyPuzzleGameId>(
  rules: DailyPuzzleGameRules<Game>,
  seat: PuzzleSeat<Game>,
  state: PuzzleState<Game>,
  branches: readonly PuzzleBranch<PuzzleAction<Game>>[],
  parentPath: readonly number[],
): PuzzleValidationResult {
  const keys = new Set<string>();
  for (const [index, branch] of branches.entries()) {
    const path = [...parentPath, index];
    const played = rules.play(state, branch.move);
    if (!played.ok) return { ok: false, path, reason: played.reason };
    const key = rules.actionKey(branch.move);
    if (keys.has(key)) return { ok: false, path, reason: "duplicate_move" };
    keys.add(key);

    const responded = playReplies(rules, seat, played.state, branch.replies);
    if (!responded.ok) return { ok: false, path, reason: responded.reason };
    if (branch.next.length === 0) continue;
    if (rules.getTurn(responded.state) !== seat)
      return { ok: false, path, reason: "not_your_turn" };
    const result = validateBranches(rules, seat, responded.state, branch.next, path);
    if (!result.ok) return result;
  }
  return { ok: true };
}
