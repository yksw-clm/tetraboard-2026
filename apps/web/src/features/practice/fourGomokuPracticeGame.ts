import type { FourGomokuState } from "@tetraboard/four-gomoku";
import { fourGomokuDefinition, type FourGomokuTypes } from "@tetraboard/four-gomoku/definition";
import { roomTimeControl, type FourGomokuRoom } from "@tetraboard/protocol";
import {
  fourColorPracticeRoom,
  type FourColorPlayers,
  type PracticeIdentity,
} from "./fourColorPracticeRoom";
import { createLocalMatch, type LocalMatch } from "./localMatch";

type PracticeTypes = FourGomokuTypes & {
  settings: FourGomokuTypes["settings"] & FourColorPlayers;
};

export type FourGomokuPracticeMatch = LocalMatch<PracticeTypes, "four-gomoku", FourColorPlayers>;
const { catalog, rules, replay } = fourGomokuDefinition;

const progression = createLocalMatch<PracticeTypes, "four-gomoku", FourColorPlayers>(
  { catalog, rules },
  {
    defaultLevel: 1,
    createSettings: (players) => ({ ...catalog.defaultSettings, players }),
    initialDetails: ({ players }) => ({ players }),
    afterTransition: (match, state) => ({ state, details: { players: match.players } }),
  },
);

function selfStanding({ state, humanSide }: FourGomokuPracticeMatch) {
  return state.standings.find(({ color }) => color === humanSide);
}

function endReason(match: FourGomokuPracticeMatch) {
  return selfStanding(match)?.reason === "resigned" ? "resigned" : "finished";
}

function toPublicGame<State extends FourGomokuState>(state: State) {
  return {
    ...state,
    board: state.board.map((row) => [...row]),
    eliminatedColors: [...state.eliminatedColors],
    completedColors: [...state.completedColors],
    standings: [...state.standings],
    winningLines: [...state.winningLines],
  };
}

function toRoomView(match: FourGomokuPracticeMatch, identity?: PracticeIdentity): FourGomokuRoom {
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
  if (initial.status !== "playing") throw new Error("Expected a playing Four Gomoku initial state");
  const steps = replay(initial, events).map((state, index) => ({
    action: events[index],
    game: toPublicGame(state),
  }));
  return {
    ...shared,
    ...waiting,
    settings,
    lastRound: {
      settings,
      game,
      players: lastRoundPlayers,
      replay: { id, initial: toPublicGame(initial), steps },
    },
  };
}

export const fourGomokuPractice = {
  ...progression,
  moveCount: ({ state }: FourGomokuPracticeMatch) => state.moveNumber,
  selfRank: (match: FourGomokuPracticeMatch) => selfStanding(match)?.rank ?? null,
  endReason,
  toRoomView,
};
