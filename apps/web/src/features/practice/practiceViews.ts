import { lazy, type ComponentType } from "react";
import type { GameId } from "@tetraboard/protocol/games";

export type PracticeViewProps = { resume: boolean; entry?: "direct" | "top_button" };

export const practiceViews = {
  "four-shogi": lazy(() => import("./FourShogiPracticeView")),
  "four-reversi": lazy(() => import("./FourReversiPracticeView")),
  "four-gomoku": lazy(() => import("./FourGomokuPracticeView")),
  reversi: lazy(() => import("./ReversiPracticeView")),
  gomoku: lazy(() => import("./GomokuPracticeView")),
  shogi: lazy(() => import("./ShogiPracticeView")),
} satisfies Record<GameId, ComponentType<PracticeViewProps>>;
