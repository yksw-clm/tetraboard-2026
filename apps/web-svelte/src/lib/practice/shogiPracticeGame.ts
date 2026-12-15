import { shogiCatalog as catalog } from "@tetraboard/shogi/catalog";
import { roomTimeControl, type ShogiRoom } from "@tetraboard/protocol";
import { getActionAvailability, getCheckState, sides, type ShogiState } from "@tetraboard/shogi";
import { shogiRules, type ShogiTypes } from "@tetraboard/shogi/rules";
import { createLocalMatch, type LocalMatch } from "./localMatch.ts";
import {
  practiceClock,
  practicePlayer,
  practiceRoomBase,
  practiceRoundPlayer,
  twoPlayerSelfRank,
  type PracticeIdentity,
} from "./twoPlayerPracticeRoom.ts";

type PracticeTypes = Omit<ShogiTypes, "action"> & {
  action: Exclude<ShogiTypes["action"], { type: "drawProposal" }>;
};
type Details = Record<never, never>;
export type ShogiPracticeMatch = LocalMatch<PracticeTypes, "shogi", Details>;

const progression = createLocalMatch<PracticeTypes, "shogi", Details>(
  {
    catalog,
    rules: {
      ...shogiRules,
      applyAction(state, side, action: ShogiTypes["action"], history) {
        if (action.type === "drawProposal")
          return { ok: false, reason: { type: "invalid_proposal" } };
        return shogiRules.applyAction(state, side, action, history);
      },
    },
  },
  {
    defaultLevel: 1,
    createSettings: (players) => ({ players }),
    initialDetails: () => ({}),
    history:
      ({ state }) =>
      (key) =>
        state.repetitions[key],
    afterTransition: (_match, state) => ({ state, details: {} }),
  },
);

function toPublicGame(state: ShogiState) {
  const { repetitions: _repetitions, board, eliminations, drawProposals, ...game } = state;
  return {
    ...game,
    board: board.map((row) => [...row]),
    eliminations: [...eliminations],
    drawProposals: [...drawProposals],
  };
}

function toRoomView(match: ShogiPracticeMatch, identity?: PracticeIdentity): ShogiRoom {
  const { state, id, level, humanSide, events } = match;
  const game = toPublicGame(state);
  const base = {
    ...practiceRoomBase(match),
    settings: { game: "shogi", timeControl: roomTimeControl },
  } as const;
  const players = sides.map((side) => ({
    ...practicePlayer(state.players[side], level, side === humanSide, identity),
    side,
  }));
  if (game.status === "playing") {
    return {
      ...base,
      status: "playing",
      roundId: id,
      positionRevision: events.length,
      players,
      game,
      eliminations: game.eliminations,
      clock: practiceClock(match, { south: 0, north: 0 }),
      lastRound: null,
      checkState: getCheckState(state),
      ...getActionAvailability(state),
    };
  }
  return {
    ...base,
    status: "waiting",
    roundId: null,
    positionRevision: 0,
    players: players.map((player) => ({ ...player, side: null })),
    game: null,
    eliminations: [],
    clock: null,
    checkState: { south: false, north: false },
    legalActions: [],
    lastRound: {
      roundId: id,
      game,
      players: players.map((player) => ({ ...practiceRoundPlayer(player), side: player.side })),
      eventCount: events.length,
    },
  };
}

function endReason({ state, humanSide }: ShogiPracticeMatch) {
  const reason = state.eliminations.find(({ side }) => side === humanSide)?.reason;
  return reason === "checkmate" || reason === "resigned" ? reason : "finished";
}

export const shogiPractice = {
  ...progression,
  moveCount: (match: ShogiPracticeMatch) => match.state.moveNumber,
  selfRank: twoPlayerSelfRank<ShogiTypes["seat"]>,
  endReason,
  toRoomView,
};
