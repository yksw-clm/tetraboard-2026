import {
  applyAction,
  getCheckState,
  getLegalActions,
  otherSide,
  type ShogiAction,
  type ShogiState,
} from "@tetraboard/shogi";
import type { PuzzleBranch } from "../src";
import { dailyPuzzleRules } from "../src/games";
import type { DifficultyBounds } from "./shogiDifficulty";

export const shogiDifficultyBounds = {
  legalActions: [75, 320],
  checkingActions: [8, 21],
  replies: [1, 3],
} as const satisfies DifficultyBounds;

export type ShogiDifficulty = { legalActions: number; checkingActions: number; replies: number };

type ShogiRejection =
  | "not_playing"
  | "mate_in_one"
  | "no_mate_in_three"
  | "multiple_first_moves"
  | "multiple_mates_after_reply";

export type ShogiAnalysis =
  | { kind: ShogiRejection }
  | { kind: "puzzle"; solution: PuzzleBranch<ShogiAction>; difficulty: ShogiDifficulty };

type Playing = Extract<ShogiState, { status: "playing" }>;

export function playShogi(state: Playing, action: ShogiAction): ShogiState {
  const result = applyAction(state, state.turn, action);
  if (!result.ok) throw new Error(`Illegal Shogi candidate: ${result.reason}`);
  return result.state;
}

function checkingActions(state: Playing) {
  const moves = getLegalActions(state);
  const opponent = otherSide(state.turn);
  return {
    legalActions: moves.length,
    checks: moves.flatMap((move) => {
      const checked = playShogi(state, move);
      return getCheckState(checked)[opponent] ? [{ move, checked }] : [];
    }),
  };
}

function isMate(state: ShogiState, winner: Playing["turn"]): boolean {
  return state.result?.reason === "checkmate" && state.result.winner === winner;
}

function replyPriority(state: Playing, reply: ShogiAction): number {
  if (reply.type === "dropPiece") return 1;
  if (state.board[reply.from.y][reply.from.x]?.kind === "king") return 0;
  return state.board[reply.to.y][reply.to.x] !== null ? 0 : 1;
}

function compareReplies(state: Playing, left: ShogiAction, right: ShogiAction): number {
  const priority = replyPriority(state, left) - replyPriority(state, right);
  if (priority) return priority;
  const leftKey = dailyPuzzleRules.shogi.actionKey(left);
  const rightKey = dailyPuzzleRules.shogi.actionKey(right);
  return Number(leftKey > rightKey) - Number(leftKey < rightKey);
}

function findForcedMate(state: Playing) {
  const replies = getLegalActions(state).sort((left, right) => compareReplies(state, left, right));
  let displayed: { reply: ShogiAction; mate: ShogiAction } | undefined;
  let multipleMates = false;
  for (const reply of replies) {
    const responded = playShogi(state, reply);
    if (responded.status !== "playing") return;
    let mate: ShogiAction | undefined;
    for (const { move, checked } of checkingActions(responded).checks) {
      if (!isMate(checked, responded.turn)) continue;
      if (mate) {
        multipleMates = true;
        break;
      }
      mate = move;
    }
    if (!mate) return;
    displayed ??= { reply, mate };
  }
  if (displayed) return { ...displayed, multipleMates, replies: replies.length };
}

export function analyzeShogi(state: ShogiState): ShogiAnalysis {
  if (state.status !== "playing") return { kind: "not_playing" };
  const { legalActions, checks } = checkingActions(state);
  const checkedStates = checks;
  if (checkedStates.some(({ checked }) => isMate(checked, state.turn)))
    return { kind: "mate_in_one" };

  let candidate:
    | ({ move: ShogiAction } & NonNullable<ReturnType<typeof findForcedMate>>)
    | undefined;
  for (const { move, checked } of checkedStates) {
    if (checked.status !== "playing") continue;
    const forced = findForcedMate(checked);
    if (!forced) continue;
    if (candidate) return { kind: "multiple_first_moves" };
    candidate = { move, ...forced };
  }
  if (!candidate) return { kind: "no_mate_in_three" };
  if (candidate.multipleMates) return { kind: "multiple_mates_after_reply" };
  return {
    kind: "puzzle",
    solution: {
      move: candidate.move,
      replies: [candidate.reply],
      next: [{ move: candidate.mate, replies: [], next: [] }],
    },
    difficulty: {
      legalActions,
      checkingActions: checks.length,
      replies: candidate.replies,
    },
  };
}
