import { validatePuzzle, type DailyPuzzle, type PuzzleState } from "../src";
import { readOptions, writePuzzles } from "./cli";
import { createRandom } from "./selfPlay";
import { difficultyRejection, type Difficulty, type DifficultyBounds } from "./shogiDifficulty";

type Game = "shogi" | "four-shogi";
type Playing<Id extends Game> = Extract<PuzzleState<Id>, { status: "playing" }>;
type Candidate = { kind: "puzzle"; difficulty: Difficulty };
type Rejection = { kind: string; difficulty?: never };

function shogiBoardKey({ board }: PuzzleState<Game>): string {
  return JSON.stringify(
    board.map((row) =>
      row.map((piece) => (piece ? [piece.side, piece.kind, piece.promoted] : null)),
    ),
  );
}

function positionKey(state: PuzzleState<Game>): string {
  return JSON.stringify([shogiBoardKey(state), state.hands]);
}

function difficultyDistribution(values: readonly Difficulty[]) {
  const metrics = {
    legalActions: values.map(({ legalActions }) => legalActions),
    checkingActions: values.map(({ checkingActions }) => checkingActions),
    replies: values.flatMap(({ replies }) => (replies === undefined ? [] : [replies])),
  };
  return Object.fromEntries(
    Object.entries(metrics).flatMap(([name, samples]) => {
      if (samples.length === 0) return [];
      samples.sort((left, right) => left - right);
      const at = (percentile: number) => samples[Math.floor((samples.length - 1) * percentile)];
      return [[name, { min: at(0), p10: at(0.1), median: at(0.5), p90: at(0.9), max: at(1) }]];
    }),
  );
}

export async function generateShogiPuzzles<Id extends Game, Analysis extends Candidate>(
  game: Id,
  selfPlay: (
    random: () => number,
    randomRate: number,
    visit: (state: Playing<Id>) => void | false,
  ) => void,
  analyze: (state: PuzzleState<Id>) => Analysis | Rejection,
  createPuzzle: (state: Playing<Id>, analysis: Analysis) => DailyPuzzle<Id> & DailyPuzzle<Game>,
  bounds: DifficultyBounds,
): Promise<void> {
  const count = process.argv[2] === "count";
  const options = readOptions(
    count ? `count:${game}` : `generate:${game}`,
    !count,
    false,
    process.argv.slice(count ? 3 : 2),
  );
  if (!options) return;
  const { seed, games, target, randomRate } = options;
  const random = createRandom(seed);
  const puzzles: DailyPuzzle<Game>[] = [];
  const seen = new Set<string>();
  const reasons: Record<string, number> = { puzzle: 0 };
  const difficulty: Difficulty[] = [];
  const reject = (kind: string) => {
    reasons[kind] = (reasons[kind] ?? 0) + 1;
  };
  let played = 0;
  let positions = 0;
  let gamesWithPuzzles = 0;
  const started = performance.now();

  while (played < games && (count || puzzles.length < target)) {
    let found = false;
    selfPlay(random, randomRate, (state) => {
      positions++;
      const analysis = analyze(state);
      if (!analysis.difficulty) return reject(analysis.kind);
      if (count) {
        reasons.puzzle++;
        difficulty.push(analysis.difficulty);
        found = true;
        return;
      }

      const rejection = difficultyRejection(analysis.difficulty, bounds);
      if (rejection) return reject(rejection);
      const key = positionKey(state);
      if (seen.has(key)) return reject("duplicate");
      const initialState = { ...state, repetitions: {} };
      if (JSON.stringify(analyze(initialState)) !== JSON.stringify(analysis)) {
        return reject("normalization_changed_analysis");
      }
      const puzzle = createPuzzle(initialState, analysis);
      const original = validatePuzzle({ ...puzzle, initialState: state });
      const normalized = validatePuzzle(puzzle);
      if (!original.ok || !normalized.ok) return reject("invalid_solution");
      seen.add(key);
      puzzles.push(puzzle);
      reasons.puzzle++;
      difficulty.push(analysis.difficulty);
      found = true;
      return false;
    });
    played++;
    if (found) gamesWithPuzzles++;
  }

  const completed = !count && puzzles.length === target;
  if (completed) await writePuzzles(game, puzzles);
  const elapsedSeconds = (performance.now() - started) / 1000;
  const puzzlePositions = reasons.puzzle;
  const puzzleCount = count ? gamesWithPuzzles : puzzles.length;
  console.log(
    JSON.stringify(
      {
        ...(game === "four-shogi" ? { mode: "singles" } : {}),
        seed,
        randomRate,
        games: played,
        positions,
        puzzlePositions,
        gamesWithPuzzles,
        positionRate: puzzlePositions / positions,
        gameRate: gamesWithPuzzles / played,
        ...(count ? {} : { target, saved: completed ? puzzles.length : 0 }),
        ...(!count && !completed ? { collected: puzzles.length } : {}),
        elapsedSeconds,
        secondsPerPuzzle: puzzleCount > 0 ? elapsedSeconds / puzzleCount : null,
        reasons,
        difficulty: difficultyDistribution(difficulty),
        atMostTwoCheckingActions: difficulty.filter(({ checkingActions }) => checkingActions <= 2)
          .length,
      },
      null,
      2,
    ),
  );
  if (!count && puzzles.length < target) process.exitCode = 1;
}
