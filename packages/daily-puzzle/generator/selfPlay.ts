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
