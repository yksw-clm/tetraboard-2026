import { match as practice, type PracticeGame } from "./practiceGame.ts";

export type LobbyGame = PracticeGame | "shogi" | "four-shogi";
export function match(value: string): value is LobbyGame {
  return practice(value) || value === "shogi" || value === "four-shogi";
}
