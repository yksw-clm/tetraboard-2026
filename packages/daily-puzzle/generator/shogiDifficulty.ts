type Range = readonly [minimum: number, maximum: number];

export type Difficulty = { legalActions: number; checkingActions: number; replies?: number };
export type DifficultyBounds = { legalActions: Range; checkingActions: Range; replies?: Range };

export function difficultyRejection(
  { legalActions, checkingActions, replies }: Difficulty,
  bounds: DifficultyBounds,
): "too_easy" | "too_hard" | undefined {
  if (
    legalActions < bounds.legalActions[0] ||
    checkingActions < bounds.checkingActions[0] ||
    (replies !== undefined && bounds.replies && replies < bounds.replies[0])
  ) {
    return "too_easy";
  }
  if (
    legalActions > bounds.legalActions[1] ||
    checkingActions > bounds.checkingActions[1] ||
    (replies !== undefined && bounds.replies && replies > bounds.replies[1])
  ) {
    return "too_hard";
  }
}
