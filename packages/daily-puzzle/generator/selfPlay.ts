import {
  applyAction as applyFourGomoku,
  createInitialState as createFourGomoku,
  type FourGomokuState,
  type GameMode,
} from "@tetraboard/four-gomoku";
import { chooseCpuMove as chooseFourGomokuMove } from "@tetraboard/four-gomoku/cpu";
import {
  applyAction as applyGomoku,
  boardSize,
  createInitialState as createGomoku,
  type GomokuState,
  type Position,
} from "@tetraboard/gomoku";
import { chooseCpuMove as chooseGomokuMove } from "@tetraboard/gomoku/cpu";
import {
  applyAction as applyFourShogi,
  createInitialState as createFourShogi,
  type FourShogiAction,
  type FourShogiState,
} from "@tetraboard/four-shogi/game";
import { chooseCpuAction as chooseFourShogiAction } from "@tetraboard/four-shogi/cpu";
import {
  applyAction as applyShogi,
  chooseCpuAction as chooseShogiAction,
  createInitialState as createShogi,
  type ShogiAction,
  type ShogiState,
} from "@tetraboard/shogi";
import { placeStone, points } from "./board";

type GameState = GomokuState | FourGomokuState;
type Visit<State> = (state: Extract<State, { status: "playing" }>) => void | false;

export const defaultRandomRate = 0.15;

export function createRandom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}

const center = (boardSize - 1) / 2;
const openingPoints = points.filter(
  ({ x, y }) => Math.abs(x - center) <= 3 && Math.abs(y - center) <= 3,
);

function selfPlay<State extends GameState>(
  state: State,
  chooseMove: (state: State, level: 1 | 2, random: () => number) => Position | null,
  apply: (
    state: State,
    action: ReturnType<typeof placeStone>,
  ) => { ok: true; state: State } | { ok: false; reason: string },
  random: () => number,
  randomRate: number,
  visit: Visit<State>,
) {
  const openingMoves = 2 + Math.floor(random() * 5);
  while (state.status === "playing") {
    if (visit(state as Extract<State, { status: "playing" }>) === false) return;
    let move: Position | null;
    if (state.moveNumber < openingMoves) {
      const empty = openingPoints.filter(({ x, y }) => state.board[y][x] === null);
      move = empty[Math.floor(random() * empty.length)];
    } else {
      move = chooseMove(state, random() < randomRate ? 1 : 2, random);
    }
    if (!move) throw new Error("No CPU move in a playing position");
    const result = apply(state, placeStone(move));
    if (!result.ok) throw new Error(`Illegal self-play move: ${result.reason}`);
    state = result.state;
  }
}

export function selfPlayGomoku(
  random: () => number,
  randomRate: number,
  visit: Visit<GomokuState>,
): void {
  selfPlay(createGomoku(true), chooseGomokuMove, applyGomoku, random, randomRate, visit);
}

export function selfPlayFourGomoku(
  mode: GameMode,
  random: () => number,
  randomRate: number,
  visit: Visit<FourGomokuState>,
): void {
  selfPlay(
    createFourGomoku(mode),
    chooseFourGomokuMove,
    applyFourGomoku,
    random,
    randomRate,
    visit,
  );
}

export function selfPlayShogi(
  random: () => number,
  randomRate: number,
  visit: Visit<ShogiState>,
): void {
  selfPlayShogiGame(
    createShogi({ players: { south: "s", north: "n" } }),
    chooseShogiAction,
    applyShogi,
    random,
    randomRate,
    visit,
  );
}

export function selfPlayFourShogi(
  random: () => number,
  randomRate: number,
  visit: Visit<FourShogiState>,
): void {
  selfPlayShogiGame(
    createFourShogi({
      mode: "singles",
      players: { south: "s", west: "w", north: "n", east: "e" },
      threePlayerAttackProhibited: true,
    }),
    chooseFourShogiAction,
    applyFourShogi,
    random,
    randomRate,
    visit,
  );
}

function selfPlayShogiGame<
  State extends ShogiState | FourShogiState,
  Action extends ShogiAction | FourShogiAction,
>(
  initial: State,
  chooseAction: (state: State, level: 1 | 2, random: () => number) => Action | null,
  apply: (
    state: State,
    side: Extract<State, { status: "playing" }>["turn"],
    action: Action,
  ) => { ok: true; state: State } | { ok: false; reason: string },
  random: () => number,
  randomRate: number,
  visit: Visit<State>,
): void {
  const openingMoves = 2 + Math.floor(random() * 5);
  let state = initial;
  while (state.status === "playing") {
    const playing = state as Extract<State, { status: "playing" }>;
    if (visit(playing) === false) return;
    const level = state.moveNumber < openingMoves || random() < randomRate ? 1 : 2;
    const action = chooseAction(state, level, random);
    if (!action) throw new Error("No CPU move in a playing position");
    const result = apply(state, playing.turn, action);
    if (!result.ok) throw new Error(`Illegal self-play move: ${result.reason}`);
    state = result.state;
  }
}
