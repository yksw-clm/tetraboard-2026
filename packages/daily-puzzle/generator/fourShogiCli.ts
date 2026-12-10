import { getLegalActions } from "@tetraboard/four-shogi/game";
import { analyzeFourShogi, fourShogiDifficultyBounds } from "./fourShogi";
import { selfPlayFourShogi } from "./selfPlay";
import { generateShogiPuzzles } from "./shogiGeneration";
import { moveNotation } from "./shogiNotation";

const sideNames = { south: "南", west: "西", north: "北", east: "東" } as const;

await generateShogiPuzzles<
  "four-shogi",
  Extract<ReturnType<typeof analyzeFourShogi>, { kind: "puzzle" }>
>(
  "four-shogi",
  selfPlayFourShogi,
  analyzeFourShogi,
  (initialState, { solution, mated }) => {
    const notation = moveNotation(initialState, solution.move, getLegalActions(initialState));
    return {
      game: "four-shogi",
      initialState,
      seat: initialState.turn,
      prompt: "1手で相手を詰ませてください。",
      explanation: `${sideNames[initialState.turn]}${notation}で${mated.map((side) => sideNames[side]).join("・")}が詰みます。`,
      solution: [solution],
    };
  },
  fourShogiDifficultyBounds,
);
