import { lazy, type ComponentType } from "react";
import type { GameId } from "@tetraboard/protocol/games";
import type { PracticeOptions } from "./practicePreferences";

export type PracticeViewProps = Partial<PracticeOptions> & {
  resume: boolean;
  entry?: "direct" | "lobby";
};

const practiceViewLoaders = {
  "four-shogi": () => import("./FourShogiPracticeView"),
  "four-reversi": () => import("./FourReversiPracticeView"),
  "four-gomoku": () => import("./FourGomokuPracticeView"),
  reversi: () => import("./ReversiPracticeView"),
  gomoku: () => import("./GomokuPracticeView"),
  shogi: () => import("./ShogiPracticeView"),
};

export function preloadPracticeView(game: GameId): void {
  void practiceViewLoaders[game]().catch(() => {
    // 遷移時の読み込みが失敗した場合は、ルートでエラーを表示します。
  });
}

export const practiceViews = {
  "four-shogi": lazy(practiceViewLoaders["four-shogi"]),
  "four-reversi": lazy(practiceViewLoaders["four-reversi"]),
  "four-gomoku": lazy(practiceViewLoaders["four-gomoku"]),
  reversi: lazy(practiceViewLoaders.reversi),
  gomoku: lazy(practiceViewLoaders.gomoku),
  shogi: lazy(practiceViewLoaders.shogi),
} satisfies Record<GameId, ComponentType<PracticeViewProps>>;
