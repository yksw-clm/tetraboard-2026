import {
  applyAction,
  chooseCpuMove,
  createInitialState,
  type ReversiState,
} from "@tetraboard/reversi";
import { placeStone } from "./board";
import { defaultRandomRate } from "./selfPlay";

export function selfPlayReversi(
  random: () => number,
  visit: (state: Extract<ReversiState, { status: "playing" }>) => void | false,
  randomRate = defaultRandomRate,
): void {
  let state = createInitialState();
  const openingMoves = 2 + Math.floor(random() * 5);
  while (state.status === "playing") {
    if (visit(state) === false) return;
    const level = state.moveNumber < openingMoves || random() < randomRate ? 1 : 2;
    const move = chooseCpuMove(state, level, random);
    if (!move) throw new Error("No CPU move in a playing position");
    const result = applyAction(state, placeStone(move));
    if (!result.ok) throw new Error(`Illegal self-play move: ${result.reason}`);
    state = result.state;
  }
}
