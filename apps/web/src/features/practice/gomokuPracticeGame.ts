import type { GomokuState } from "@tetraboard/gomoku";
import { gomokuDefinition, type GomokuTypes } from "@tetraboard/gomoku/definition";
import { roomTimeControl, type GomokuRoom } from "@tetraboard/protocol";
import { createLocalMatch, type LocalMatch } from "./localMatch";
import {
  practiceClock,
  practicePlayer,
  practiceRoomBase,
  practiceRoundPlayer,
  twoPlayerSelfRank,
  type PracticeIdentity,
} from "./twoPlayerPracticeRoom";

type Details = { players: Record<GomokuTypes["seat"], string> };
type PracticeTypes = Omit<GomokuTypes, "settings"> & {
  settings: GomokuTypes["settings"] & Details;
};
export type GomokuPracticeMatch = LocalMatch<PracticeTypes, "gomoku", Details>;

const { catalog, rules, replay } = gomokuDefinition;
const progression = createLocalMatch<PracticeTypes, "gomoku", Details>(gomokuDefinition, {
  defaultLevel: 1,
  createSettings: (players) => ({ ...catalog.defaultSettings, players }),
  initialDetails: ({ players }) => ({ players }),
  afterTransition: ({ players }, state) => ({ state, details: { players } }),
});

function toPublicGame(state: GomokuState) {
  return {
    ...state,
    board: state.board.map((row) => [...row]),
    eliminatedColors: [...state.eliminatedColors],
  };
}

function toRoomView(match: GomokuPracticeMatch, identity?: PracticeIdentity): GomokuRoom {
  const { id, level, humanSide, events } = match;
  const game = toPublicGame(match.state);
  const settings = {
    game: "gomoku",
    timeControl: roomTimeControl,
    forbiddenRules: game.forbiddenRules,
  } as const;
  const base = { ...practiceRoomBase(match), settings };
  const players = catalog.seats.map((color) => ({
    ...practicePlayer(match.players[color], level, color === humanSide, identity),
    color,
  }));
  if (game.status === "playing") {
    return {
      ...base,
      status: "playing",
      roundId: id,
      positionRevision: events.length,
      players,
      game,
      eliminations: [],
      clock: practiceClock(match, { black: 0, white: 0 }),
      lastRound: null,
    };
  }
  const initial = toPublicGame(rules.createInitialState(settings));
  if (initial.status !== "playing") throw new Error("練習対局を開始できませんでした。");
  const states = replay(initial, events);
  return {
    ...base,
    status: "waiting",
    roundId: null,
    positionRevision: 0,
    players: players.map((player) => ({ ...player, color: null })),
    game: null,
    eliminations: [],
    clock: null,
    lastRound: {
      settings,
      game,
      players: players.map((player) => ({ ...practiceRoundPlayer(player), color: player.color })),
      replay: {
        id,
        initial,
        steps: events.map((action, index) => ({ action, game: toPublicGame(states[index]) })),
      },
    },
  };
}

export const gomokuPractice = {
  ...progression,
  moveCount: (match: GomokuPracticeMatch) => match.state.moveNumber,
  selfRank: twoPlayerSelfRank<GomokuTypes["seat"]>,
  endReason: ({ events }: GomokuPracticeMatch) =>
    events.at(-1)?.type === "eliminate" ? ("resigned" as const) : ("finished" as const),
  toRoomView,
};
