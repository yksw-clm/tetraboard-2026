import { fourReversiCatalog as catalog } from "@tetraboard/four-reversi/catalog";
import { teamForColor, type FourReversiState } from "@tetraboard/four-reversi";
import {
  fourReversiRules,
  fourReversiReplay,
  type FourReversiTypes,
} from "@tetraboard/four-reversi/rules";
import { roomTimeControl, type FourReversiRoom } from "@tetraboard/protocol";
import {
  fourColorPracticeRoom,
  type FourColorPlayers,
  type PracticeIdentity,
} from "./fourColorPracticeRoom.ts";
import { createLocalMatch, doublesRank, type LocalMatch } from "./localMatch.ts";
import { createStonePracticeStorage } from "./stonePracticeStorage.ts";

type PracticeTypes = FourReversiTypes & {
  settings: FourReversiTypes["settings"] & FourColorPlayers;
};

export type FourReversiPracticeMatch = LocalMatch<PracticeTypes, "four-reversi", FourColorPlayers>;
const rules = fourReversiRules;

const progression = createLocalMatch<PracticeTypes, "four-reversi", FourColorPlayers>(
  { catalog, rules },
  {
    defaultLevel: 1,
    createSettings: (players, mode) => ({ ...catalog.defaultSettings, players, mode }),
    initialDetails: ({ players }) => ({ players }),
    afterTransition: (match, state) => ({ state, details: { players: match.players } }),
  },
);

function selfRank({ state, humanSide }: FourReversiPracticeMatch): number | null {
  if (state.result?.mode === "doubles")
    return doublesRank(state.result.winner, teamForColor(humanSide));
  if (state.mode === "doubles") return null;
  if (state.result?.mode === "singles") {
    return state.result.standings.find(({ color }) => color === humanSide)?.rank ?? null;
  }
  const index = state.eliminatedColors.indexOf(humanSide);
  return index === -1 ? null : catalog.seats.length - index;
}

function endReason({ state, humanSide }: FourReversiPracticeMatch) {
  return state.eliminatedColors.includes(humanSide) ? "resigned" : "finished";
}

function toPublicGame<State extends FourReversiState>(state: State) {
  return {
    ...state,
    board: state.board.map((row) => [...row]),
    eliminatedColors: [...state.eliminatedColors],
    consecutivePasses: [...state.consecutivePasses],
  };
}

function toRoomView(match: FourReversiPracticeMatch, identity?: PracticeIdentity): FourReversiRoom {
  const { id, state, events } = match;
  const { shared, playing, waiting, lastRoundPlayers } = fourColorPracticeRoom(
    catalog.seats,
    match,
    identity,
  );
  const settings = { game: catalog.id, mode: state.mode, timeControl: roomTimeControl };
  const game = toPublicGame(state);
  if (game.status === "playing") return { ...shared, ...playing, settings, game };

  const initial = rules.createInitialState(settings);
  if (initial.status !== "playing")
    throw new Error("Expected a playing Four Reversi initial state");
  const steps = fourReversiReplay(initial, events).map((state, index) => {
    const { passedColors, ...action } = events[index]!;
    return { action, game: toPublicGame(state), passedColors: [...passedColors] };
  });
  return {
    ...shared,
    ...waiting,
    settings,
    lastRound: {
      game,
      players: lastRoundPlayers,
      replay: { id, initial: toPublicGame(initial), steps },
    },
  };
}

export const fourReversiPractice = {
  ...progression,
  moveCount: ({ state }: FourReversiPracticeMatch) => state.moveNumber,
  selfRank,
  endReason,
  toRoomView,
};

export const fourReversiPracticeStorage = createStonePracticeStorage(
  "four-reversi",
  catalog.seats,
  fourReversiPractice,
);
