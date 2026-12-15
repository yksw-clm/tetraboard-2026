import type { PracticeGame } from "../../../params/practiceGame.ts";

export function loadPracticeView(game: PracticeGame) {
  if (game === "four-shogi") return import("./FourShogiPracticeView.svelte");
  if (game === "shogi") return import("./ShogiPracticeView.svelte");
  if (game === "four-gomoku") return import("./FourGomokuPracticeView.svelte");
  if (game === "four-reversi") return import("./FourReversiPracticeView.svelte");
  return game === "gomoku"
    ? import("./GomokuPracticeView.svelte")
    : import("./ReversiPracticeView.svelte");
}
