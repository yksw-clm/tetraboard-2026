import { lazy, type ComponentType } from "react";
import type { BoardAppearanceChoiceGroupsProps } from "./BoardAppearanceChoiceGroups";

export function lazyBoardAppearanceChoices(
  load: () => Promise<{ default: ComponentType<BoardAppearanceChoiceGroupsProps> }>,
) {
  return lazy(() =>
    load().catch(() => ({
      default: ({ children }: BoardAppearanceChoiceGroupsProps) => children(false),
    })),
  );
}

export const boardAppearanceChoices = {
  Content: lazyBoardAppearanceChoices(() => import("./BoardAppearanceChoiceGroups")),
};
