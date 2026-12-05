import { createContext, useContext, useEffect } from "react";
import type { BoardAppearanceFamily } from "./boardAppearance";

type BoardAppearanceSettings = {
  profileId: string | null;
  select: (family: BoardAppearanceFamily, value: string) => void;
};

export type VerifiedBoardAppearance = BoardAppearanceSettings & {
  selected: string;
  expires: number;
};

export const loadBoardAppearanceVerification = () => import("./BoardAppearanceVerification");

export const BoardAppearanceSettingsContext = createContext<
  | (BoardAppearanceSettings & {
      family: BoardAppearanceFamily;
      selected: string;
      setBoardVisible: (visible: boolean) => void;
      setSettingsVisible: (visible: boolean) => void;
    })
  | null
>(null);

export function useBoardAppearanceSelection(): string {
  return useContext(BoardAppearanceSettingsContext)?.selected ?? "classic";
}

export function useBoardAppearanceVisibility(source: "board" | "settings", visible: boolean) {
  const settings = useContext(BoardAppearanceSettingsContext);
  const setVisible = source === "board" ? settings?.setBoardVisible : settings?.setSettingsVisible;
  useEffect(() => {
    if (!setVisible || !visible) return;
    setVisible(true);
    return () => setVisible(false);
  }, [setVisible, visible]);
}
