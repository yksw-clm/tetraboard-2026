import type {
  EliminationReason,
  GameActionResult,
  GameDefinition,
} from "@tetraboard/game-contract";
import type { CpuLevel } from "./cpu";
import {
  applyAction,
  createInitialState,
  eliminateSide,
  setDrawProposal,
  type FourShogiAction,
  type FourShogiState,
  type GameResult,
  type InitialStateOptions,
  type MoveError,
  type RepetitionLookup,
  type Side,
} from "./game";
import type { FourShogiReplayEvent } from "./replay";

export type FourShogiGameAction = FourShogiAction | { type: "drawProposal"; proposed: boolean };
export interface FourShogiTypes {
  state: FourShogiState;
  seat: Side;
  action: FourShogiGameAction;
  event: FourShogiReplayEvent;
  settings: InitialStateOptions;
  result: GameResult;
  rejection: { type: MoveError | "invalid_proposal" };
  cpuLevel: CpuLevel;
  history: RepetitionLookup;
  replayInitial: InitialStateOptions;
  externalOptions: {
    events: readonly FourShogiReplayEvent[];
    profile: { profileId: string };
  };
  externalMove: FourShogiAction;
}

function apply(
  state: FourShogiState,
  side: Side,
  action: FourShogiGameAction,
  history?: RepetitionLookup,
): GameActionResult<FourShogiState, FourShogiReplayEvent, FourShogiTypes["rejection"]> {
  const result =
    action.type === "drawProposal"
      ? setDrawProposal(state, side, action.proposed)
      : applyAction(state, side, action, history);
  if (!result.ok) return { ok: false, reason: { type: result.reason } };
  return {
    ok: true,
    state: result.state,
    event:
      action.type === "drawProposal"
        ? { type: "drawProposal", side, proposed: action.proposed }
        : { type: "action", side, action },
  };
}

function eliminate(
  state: FourShogiState,
  side: Side,
  reason: EliminationReason,
  history?: RepetitionLookup,
) {
  const result = eliminateSide(state, side, reason, history);
  if (!result.ok) throw new Error(`Could not eliminate FourShogi player: ${result.reason}`);
  return { state: result.state, event: { type: "eliminate" as const, side, reason } };
}

export const fourShogiRules: GameDefinition<FourShogiTypes, "four-shogi">["rules"] = {
  createInitialState,
  getTurn: (state) => state.turn,
  getResult: (state) => state.result,
  applyAction: apply,
  eliminateSeat: eliminate,
  requiresTurn: () => true,
  endsTurn: (action) => action.type !== "drawProposal",
};
