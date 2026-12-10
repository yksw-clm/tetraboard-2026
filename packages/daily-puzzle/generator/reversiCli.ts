import { parseArgs } from "node:util";
import type { DailyPuzzle } from "../src";
import { colorNames, coordinate } from "./board";
import { writePuzzles } from "./cli";
import { analyzeReversi, countEmptySquares, type ReversiAnalysis } from "./reversi";
import { selfPlayReversi } from "./reversiSelfPlay";
import { createRandom, defaultRandomRate } from "./selfPlay";

function readOptions(args: string[]) {
  const { values } = parseArgs({
    args: args[0] === "--" ? args.slice(1) : args,
    options: {
      seed: { type: "string", default: "323" },
      games: { type: "string", default: "1000" },
      "random-rate": { type: "string", default: String(defaultRandomRate) },
      target: { type: "string", default: "30" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(
      `mise exec -- bun run --cwd packages/daily-puzzle generate:reversi [--seed 323] [--games 1000] [--random-rate ${defaultRandomRate}] [--target 30]`,
    );
    return null;
  }
  const seed = readInteger("--seed", values.seed, 0, 0xffffffff);
  const games = readInteger("--games", values.games, 1);
  const target = readInteger("--target", values.target, 1);
  const randomRate = Number(values["random-rate"]);
  if (
    !values["random-rate"].trim() ||
    !Number.isFinite(randomRate) ||
    randomRate < 0 ||
    randomRate > 1
  )
    throw new Error("--random-rate must be a number from 0 to 1");
  return { seed, games, target, randomRate };
}

function readInteger(
  flag: string,
  input: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const value = Number(input);
  if (!input.trim() || !Number.isSafeInteger(value) || value < min || value > max)
    throw new Error(`${flag} must be an integer from ${min} to ${max}`);
  return value;
}

function describeDiff(diff: number): string {
  if (diff === 0) return "引き分け";
  return `${Math.abs(diff)}枚差で${diff > 0 ? "勝ち" : "負け"}`;
}

export function generateReversiPuzzles({
  seed,
  games,
  target,
  randomRate,
}: NonNullable<ReturnType<typeof readOptions>>) {
  const random = createRandom(seed);
  const puzzles: DailyPuzzle<"reversi">[] = [];
  const seenBoards = new Set<string>();
  const reasons: Record<ReversiAnalysis["kind"] | "duplicate_board", number> = {
    not_playing: 0,
    eliminated: 0,
    empties_out_of_range: 0,
    too_few_moves: 0,
    too_many_moves: 0,
    multiple_best_moves: 0,
    greedy_finds_answer: 0,
    cpu_finds_answer: 0,
    puzzle: 0,
    duplicate_board: 0,
  };
  const emptiesDistribution: Record<number, number> = {};
  const legalMoveDistribution: Record<number, number> = {};
  const bestSecondGapDistribution: Record<number, number> = {};
  let played = 0;
  let positions = 0;

  while (played < games && puzzles.length < target) {
    selfPlayReversi(
      random,
      (state) => {
        const empties = countEmptySquares(state.board);
        if (empties < 10) return false;
        if (empties > 14) return;

        positions++;
        const analysis = analyzeReversi(state);
        if (analysis.kind !== "puzzle") {
          reasons[analysis.kind]++;
          return;
        }
        const key = JSON.stringify(state.board);
        if (seenBoards.has(key)) {
          reasons.duplicate_board++;
          return;
        }
        seenBoards.add(key);
        reasons.puzzle++;

        const { legalMoves, bestDiff, secondDiff, finalCounts, solution } = analysis;
        const gap = bestDiff - secondDiff;
        emptiesDistribution[empties] = (emptiesDistribution[empties] ?? 0) + 1;
        legalMoveDistribution[legalMoves] = (legalMoveDistribution[legalMoves] ?? 0) + 1;
        bestSecondGapDistribution[gap] = (bestSecondGapDistribution[gap] ?? 0) + 1;

        const name = colorNames[state.turn];
        const square = coordinate(solution.move.position);
        const stones = `${colorNames.black}${finalCounts.black}・${colorNames.white}${finalCounts.white}`;
        puzzles.push({
          game: "reversi",
          initialState: state,
          seat: state.turn,
          prompt: `${name}番、残り${empties}マスです。最後まで読み切って、石の差が一番大きくなる手を打ってください。`,
          explanation: `${name}${square}が最善です。お互いに最善を尽くすと${stones}で${describeDiff(bestDiff)}。ほかの手では最大で${describeDiff(secondDiff)}です。`,
          solution: [solution],
        });
        return false;
      },
      randomRate,
    );
    played++;
  }

  return {
    puzzles,
    stats: {
      seed,
      randomRate,
      games: played,
      positions,
      reasons,
      target,
      accepted: puzzles.length,
      emptiesDistribution,
      legalMoveDistribution,
      bestSecondGapDistribution,
    },
  };
}

if (import.meta.main) {
  const options = readOptions(process.argv.slice(2));
  if (options) {
    const started = performance.now();
    const { puzzles, stats } = generateReversiPuzzles(options);
    const saved = puzzles.length === options.target ? puzzles.length : 0;
    if (saved > 0) await writePuzzles("reversi", puzzles);
    else process.exitCode = 1;
    const elapsedSeconds = (performance.now() - started) / 1000;
    const secondsPerPuzzle = puzzles.length > 0 ? elapsedSeconds / puzzles.length : null;
    console.log(JSON.stringify({ ...stats, saved, elapsedSeconds, secondsPerPuzzle }, null, 2));
  }
}
