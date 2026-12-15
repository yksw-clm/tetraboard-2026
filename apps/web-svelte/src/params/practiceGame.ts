export type PracticeGame = "gomoku" | "reversi";
export function match(value: string): value is PracticeGame {
  return value === "gomoku" || value === "reversi";
}
