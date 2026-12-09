import { lazy, type ComponentType } from "react";
import type { DailyPuzzleGameId } from "@tetraboard/daily-puzzle";
import type { DailyPuzzleBoardProps } from "./dailyPuzzlePlay";

export const dailyPuzzleBoards: {
  [Game in DailyPuzzleGameId]: ComponentType<DailyPuzzleBoardProps<Game>>;
} = {
  shogi: lazy(() => import("./boards/DailyShogiBoard")),
  "four-shogi": lazy(() => import("./boards/DailyFourShogiBoard")),
  reversi: lazy(() => import("./boards/DailyReversiBoard")),
  "four-reversi": lazy(() => import("./boards/DailyFourReversiBoard")),
  gomoku: lazy(() => import("./boards/DailyGomokuBoard")),
  "four-gomoku": lazy(() => import("./boards/DailyFourGomokuBoard")),
};

export function puzzleMatchMetadata() {
  return {
    id: "daily-puzzle",
    level: 1,
    startedAtMs: 0,
    entry: "direct",
    endReported: false,
    events: [],
  } as const;
}
