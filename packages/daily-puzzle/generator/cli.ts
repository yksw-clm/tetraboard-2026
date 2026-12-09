import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import type { DailyPuzzle } from "../src";
import { defaultRandomRate } from "./selfPlay";

export function readOptions(
  command: string,
  generate: boolean,
  fourGomoku = false,
  args = process.argv.slice(2),
) {
  const countFourGomoku = fourGomoku && !generate;
  const { values } = parseArgs({
    args,
    options: {
      seed: { type: "string", default: "324" },
      games: { type: "string", default: generate && !fourGomoku ? "1000" : "100" },
      "random-rate": { type: "string", default: String(defaultRandomRate) },
      ...(generate ? { target: { type: "string", default: "30" } } : {}),
      ...(fourGomoku ? { mode: { type: "string", default: "singles" } } : {}),
      ...(countFourGomoku ? { thresholds: { type: "string" } } : {}),
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    const mode = fourGomoku ? " [--mode singles" + (generate ? "]" : "|doubles]") : "";
    const target = generate ? " [--target 30]" : "";
    const thresholds = countFourGomoku ? " [--thresholds 2,3,4]" : "";
    console.log(
      `mise exec -- bun run --cwd packages/daily-puzzle ${command}${mode} [--seed 324] [--games ${values.games}] [--random-rate ${defaultRandomRate}]${target}${thresholds}`,
    );
    return null;
  }
  const seed = readInteger("--seed", values.seed, 0, 0xffffffff);
  const games = readInteger("--games", values.games, 1);
  const target = generate ? readInteger("--target", values.target, 1) : 0;
  const randomRate = Number(values["random-rate"]);
  if (
    !values["random-rate"].trim() ||
    !Number.isFinite(randomRate) ||
    randomRate < 0 ||
    randomRate > 1
  ) {
    throw new Error("--random-rate must be a number from 0 to 1");
  }
  const mode = values.mode ?? "singles";
  if (mode !== "singles" && (mode !== "doubles" || generate))
    throw new Error(generate ? "Generation requires singles" : "--mode must be singles or doubles");
  const thresholds =
    typeof values.thresholds === "string"
      ? [
          ...new Set(
            values.thresholds.split(",").map((value) => readInteger("--thresholds", value, 1)),
          ),
        ]
      : undefined;
  return { seed, games, target, randomRate, mode, thresholds } as const;
}

function readInteger(flag: string, input: unknown, min: number, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(input);
  if (
    typeof input !== "string" ||
    !input.trim() ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    throw new Error(`${flag} must be an integer from ${min} to ${max}`);
  return value;
}

export async function writePuzzles(game: DailyPuzzle["game"], puzzles: readonly DailyPuzzle[]) {
  const path = new URL(`../puzzles/${game}.json`, import.meta.url);
  const formatter = Bun.spawnSync(["oxfmt", "--stdin-filepath", fileURLToPath(path)], {
    stdin: Buffer.from(JSON.stringify(puzzles, null, 2) + "\n"),
  });
  if (formatter.exitCode !== 0) throw new Error(formatter.stderr.toString() || "oxfmt failed");
  await Bun.write(path, formatter.stdout);
}
