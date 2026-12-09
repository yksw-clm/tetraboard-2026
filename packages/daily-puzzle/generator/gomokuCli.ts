import type { DailyPuzzle, PuzzleAction, PuzzleBranch } from "../src";
import { colorNames, coordinate } from "./board";
import { readOptions, writePuzzles } from "./cli";
import { analyzeGomoku } from "./gomoku";
import { createRandom, selfPlayGomoku } from "./selfPlay";
import { otherColor } from "./vcfSearch";

function explain(branch: PuzzleBranch<PuzzleAction<"gomoku">>, solver: "black" | "white"): string {
  const move = `${colorNames[solver]}${coordinate(branch.move.position)}`;
  if (branch.next.length === 0) return `${move}で五。`;
  const reply = `${colorNames[otherColor(solver)]}${coordinate(branch.replies[0].position)}`;
  return `${move}で四、${reply}で止める、${explain(branch.next[0], solver)}`;
}

const options = readOptions("generate:gomoku", true);
if (options) {
  const { seed, games, target, randomRate } = options;
  const random = createRandom(seed);
  const puzzles: DailyPuzzle<"gomoku">[] = [];
  const seenBoards = new Set<string>();
  const lengths: Record<number, number> = { 3: 0, 5: 0, 7: 0 };
  const colors = { black: 0, white: 0 };
  let played = 0;
  let positions = 0;
  const started = performance.now();

  while (played < games && puzzles.length < target) {
    selfPlayGomoku(random, randomRate, (state) => {
      positions++;
      const analysis = analyzeGomoku(state);
      if (analysis.kind !== "puzzle") return;
      const key = JSON.stringify(state.board);
      if (seenBoards.has(key)) return;
      seenBoards.add(key);
      const length = 2 * analysis.solverMoves - 1;
      lengths[length]++;
      colors[state.turn]++;
      puzzles.push({
        game: "gomoku",
        initialState: state,
        seat: state.turn,
        prompt: `${colorNames[state.turn]}番です。四を続けて${length}手で勝ってください。`,
        explanation: explain(analysis.solution, state.turn),
        solution: [analysis.solution],
      });
      return false;
    });
    played++;
  }

  await writePuzzles("gomoku", puzzles);
  console.log(
    JSON.stringify(
      {
        seed,
        randomRate,
        games: played,
        positions,
        target,
        saved: puzzles.length,
        lengths,
        colors,
        elapsedSeconds: (performance.now() - started) / 1000,
      },
      null,
      2,
    ),
  );
  if (puzzles.length < target) process.exitCode = 1;
}
