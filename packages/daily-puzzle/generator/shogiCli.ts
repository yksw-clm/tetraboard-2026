import { getLegalActions } from "@tetraboard/shogi";
import { selfPlayShogi } from "./selfPlay";
import { analyzeShogi, playShogi, shogiDifficultyBounds } from "./shogi";
import { generateShogiPuzzles } from "./shogiGeneration";
import { moveNotation } from "./shogiNotation";

const marks = { south: "▲", north: "△" } as const;

await generateShogiPuzzles<"shogi", Extract<ReturnType<typeof analyzeShogi>, { kind: "puzzle" }>>(
  "shogi",
  selfPlayShogi,
  analyzeShogi,
  (initialState, { solution }) => {
    const first = solution.move;
    const reply = solution.replies[0];
    const last = solution.next[0].move;
    const checked = playShogi(initialState, first);
    if (checked.status !== "playing") throw new Error("Expected a reply to the first move");
    const responded = playShogi(checked, reply);
    if (responded.status !== "playing") throw new Error("Expected a final mating move");
    const firstText = moveNotation(initialState, first, getLegalActions(initialState));
    const replyText = moveNotation(checked, reply, getLegalActions(checked), first.to);
    const lastText = moveNotation(responded, last, getLegalActions(responded), reply.to);
    return {
      game: "shogi",
      initialState,
      seat: initialState.turn,
      prompt: "3手で詰ませてください。",
      explanation: `${marks[initialState.turn]}${firstText}、${marks[checked.turn]}${replyText}、${marks[responded.turn]}${lastText}まで3手詰め。`,
      solution: [solution],
    };
  },
  shogiDifficultyBounds,
);
