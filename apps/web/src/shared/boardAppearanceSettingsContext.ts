import { createContext } from "react";
import type { BoardAppearanceFamily } from "./boardAppearance";

export type BoardAppearanceSettings = {
  profileId: string | null;
  select: (family: BoardAppearanceFamily, value: string) => void;
};

export const BoardAppearanceSettingsContext = createContext<
  | (BoardAppearanceSettings & {
      family: BoardAppearanceFamily;
      checking: boolean;
      setBoardVisible: (visible: boolean) => void;
      setSettingsVisible: (visible: boolean) => void;
    })
  | null
>(null);
