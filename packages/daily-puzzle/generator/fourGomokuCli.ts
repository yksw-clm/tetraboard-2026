import type { DailyPuzzle } from "../src";
import { colorNames, coordinate } from "./board";
import { readOptions, writePuzzles } from "./cli";
import { analyzeFourGomoku, createFourGomokuSolution, type FourGomokuAnalysis } from "./fourGomoku";
import { createRandom, selfPlayFourGomoku } from "./selfPlay";

const generate = process.argv[2] === "generate";
const options = readOptions(
  generate ? "generate:four-gomoku" : "count:four-gomoku",
  generate,
  true,
  process.argv.slice(generate ? 3 : 2),
);

if (options?.thresholds) {
  countThresholds(options, options.thresholds);
} else if (options) {
  const { mode, games, seed, randomRate, target } = options;
  const random = createRandom(seed);
  const puzzles: DailyPuzzle<"four-gomoku">[] = [];
  const seenBoards = new Set<string>();
  const reasons = createReasonCounts();
  let played = 0;
  let positions = 0;
  let gamesWithPuzzles = 0;
  const started = performance.now();

  while (played < games && (!generate || puzzles.length < target)) {
    let found = false;
    selfPlayFourGomoku(mode, random, randomRate, (state) => {
      positions++;
      const analysis = analyzeFourGomoku(state);
      reasons[analysis.kind]++;
      if (analysis.kind !== "puzzle") return;
      found = true;
      if (!generate) return;
      const key = JSON.stringify(state.board);
      if (seenBoards.has(key)) return;
      seenBoards.add(key);
      puzzles.push({
        game: "four-gomoku",
        initialState: state,
        seat: state.turn,
        prompt: "1手で、次の2人では止めきれない形を作ってください。",
        explanation: `${colorNames[state.turn]}${coordinate(analysis.move)}に置くと五になる点が${analysis.winningPoints.length}か所でき、次の2人では止めきれません。`,
        solution: [createFourGomokuSolution(analysis)],
      });
      return false;
    });
    played++;
    if (found) gamesWithPuzzles++;
  }

  if (generate) await writePuzzles("four-gomoku", puzzles);
  const elapsedSeconds = (performance.now() - started) / 1000;
  const puzzlePositions = reasons.puzzle;
  console.log(
    JSON.stringify(
      {
        mode,
        seed,
        randomRate,
        games: played,
        positions,
        puzzlePositions,
        gamesWithPuzzles,
        positionRate: puzzlePositions / positions,
        gameRate: gamesWithPuzzles / played,
        elapsedSeconds,
        secondsPerPuzzle: puzzlePositions > 0 ? elapsedSeconds / puzzlePositions : null,
        reasons,
        ...(generate ? { target, saved: puzzles.length } : {}),
      },
      null,
      2,
    ),
  );
}

function createReasonCounts(): Record<FourGomokuAnalysis["kind"], number> {
  return {
    puzzle: 0,
    not_playing: 0,
    fewer_than_four_players: 0,
    immediate_five: 0,
    no_candidate: 0,
    opponent_threat: 0,
    multiple_candidates: 0,
  };
}

function countThresholds(
  { mode, games, seed, randomRate }: NonNullable<ReturnType<typeof readOptions>>,
  thresholds: readonly number[],
) {
  const random = createRandom(seed);
  const counts = thresholds.map((threshold) => ({
    threshold,
    reasons: createReasonCounts(),
    gamesWithPuzzles: 0,
  }));
  let positions = 0;
  const started = performance.now();

  for (let played = 0; played < games; played++) {
    const found = new Set<number>();
    selfPlayFourGomoku(mode, random, randomRate, (state) => {
      positions++;
      for (const { threshold, reasons } of counts) {
        const { kind } = analyzeFourGomoku(state, threshold);
        reasons[kind]++;
        if (kind === "puzzle") found.add(threshold);
      }
    });
    for (const count of counts) {
      if (found.has(count.threshold)) count.gamesWithPuzzles++;
    }
  }

  const elapsedSeconds = (performance.now() - started) / 1000;
  console.log(
    JSON.stringify(
      {
        mode,
        seed,
        randomRate,
        games,
        positions,
        elapsedSeconds,
        thresholds: counts.map(({ threshold, reasons, gamesWithPuzzles }) => {
          const puzzlePositions = reasons.puzzle;
          return {
            threshold,
            puzzlePositions,
            gamesWithPuzzles,
            positionRate: puzzlePositions / positions,
            gameRate: gamesWithPuzzles / games,
            secondsPerPuzzleGame: gamesWithPuzzles > 0 ? elapsedSeconds / gamesWithPuzzles : null,
            secondsPerPuzzlePosition: puzzlePositions > 0 ? elapsedSeconds / puzzlePositions : null,
            reasons,
          };
        }),
      },
      null,
      2,
    ),
  );
}
