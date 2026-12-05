import { lazy, type ComponentType } from "react";
import type { BoardAppearanceFamily } from "../boardAppearance";

export type BoardAppearanceChoicesProps = {
  selected: string;
  onSelect: (value: string) => void;
};

export function lazyBoardAppearanceChoices(
  load: () => Promise<{ default: ComponentType<BoardAppearanceChoicesProps> }>,
) {
  return lazy(() => load().catch(() => ({ default: () => null })));
}

export const boardAppearanceChoices = {
  shogi: lazyBoardAppearanceChoices(() => import("./ShogiAppearanceChoices")),
  reversi: lazyBoardAppearanceChoices(() => import("./ReversiAppearanceChoices")),
  gomoku: lazyBoardAppearanceChoices(() => import("./GomokuAppearanceChoices")),
} satisfies Record<BoardAppearanceFamily, ComponentType<BoardAppearanceChoicesProps>>;
