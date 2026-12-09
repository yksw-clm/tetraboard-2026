import type { BoardAppearanceFamily } from "../boardAppearance";
import { loadReversiAppearanceStyles } from "../reversiAppearance";

export function createAppearanceLoader<T>(load: () => Promise<T>) {
  let result: T | null | undefined;
  let pending: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  function finish(value: T | null) {
    result = value;
    for (const listener of listeners) listener();
  }
  return {
    getSnapshot: () => result,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load: () => (pending ??= load().then(finish, () => finish(null))),
  };
}

export const boardAppearanceChoices = {
  groups: createAppearanceLoader(() => import("./BoardAppearanceChoiceGroups")),
};
export const reversiPreviewStyles = createAppearanceLoader(() => loadReversiAppearanceStyles());

export function preloadBoardAppearanceChoices(family?: BoardAppearanceFamily) {
  void boardAppearanceChoices.groups.load();
  if (!family || family === "reversi") void reversiPreviewStyles.load();
}
