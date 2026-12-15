import { reversiCatalog as catalog } from "@tetraboard/reversi/catalog";
import { roomTimeControl, type ReversiRoom } from "@tetraboard/protocol";
import type { ReversiState } from "@tetraboard/reversi";
import { reversiRules, reversiReplay, type ReversiTypes } from "@tetraboard/reversi/rules";
import { createLocalMatch, type LocalMatch } from "./localMatch.ts";
import {
  practiceClock,
  practicePlayer,
  practiceRoomBase,
  practiceRoundPlayer,
  twoPlayerSelfRank,
  type PracticeIdentity,
} from "./twoPlayerPracticeRoom.ts";
import { createStonePracticeStorage } from "./stonePracticeStorage.ts";

type Details = { players: Record<ReversiTypes["seat"], string> };
type PracticeTypes = Omit<ReversiTypes, "settings"> & { settings: Details };
export type ReversiPracticeMatch = LocalMatch<PracticeTypes, "reversi", Details>;

const rules = reversiRules;
const progression = createLocalMatch<PracticeTypes, "reversi", Details>(
  {
    catalog,
    rules: {
      ...rules,
      createInitialState: () => rules.createInitialState(catalog.defaultSettings),
    },
  },
  {
    defaultLevel: 1,
    createSettings: (players) => ({ players }),
    initialDetails: ({ players }) => ({ players }),
    afterTransition: ({ players }, state) => ({ state, details: { players } }),
  },
);

function toPublicGame(state: ReversiState) {
  return {
    ...state,
    board: state.board.map((row) => [...row]),
    eliminatedColors: [...state.eliminatedColors],
    consecutivePasses: [...state.consecutivePasses],
  };
}

function toRoomView(match: ReversiPracticeMatch, identity?: PracticeIdentity): ReversiRoom {
  const { id, level, humanSide, events } = match;
  const game = toPublicGame(match.state);
  const base = {
    ...practiceRoomBase(match),
    settings: { game: "reversi", timeControl: roomTimeControl },
  } as const;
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
  const initial = toPublicGame(rules.createInitialState(catalog.defaultSettings));
  if (initial.status !== "playing") throw new Error("練習対局を開始できませんでした。");
  const states = reversiReplay(initial, events);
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
      game,
      players: players.map((player) => ({ ...practiceRoundPlayer(player), color: player.color })),
      replay: {
        id,
        initial,
        steps: events.map(({ passedColors, ...action }, index) => ({
          action,
          game: toPublicGame(states[index]!),
          passedColors: [...passedColors],
        })),
      },
    },
  };
}

export const reversiPractice = {
  ...progression,
  moveCount: (match: ReversiPracticeMatch) => match.state.moveNumber,
  selfRank: twoPlayerSelfRank<ReversiTypes["seat"]>,
  endReason: ({ events }: ReversiPracticeMatch) =>
    events.at(-1)?.type === "eliminate" ? ("resigned" as const) : ("finished" as const),
  toRoomView,
};

export const reversiPracticeStorage = createStonePracticeStorage(
  "reversi",
  catalog.seats,
  reversiPractice,
);
