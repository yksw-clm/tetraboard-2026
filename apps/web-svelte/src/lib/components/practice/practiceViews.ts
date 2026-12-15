import type { PracticeGame } from "../../../params/practiceGame.ts";

export function loadPracticeView(game: PracticeGame) {
  return game === "gomoku"
    ? import("./GomokuPracticeView.svelte")
    : import("./ReversiPracticeView.svelte");
}
