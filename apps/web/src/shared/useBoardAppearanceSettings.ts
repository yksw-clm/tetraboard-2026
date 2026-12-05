import { createContext, useContext, useEffect } from "react";
import type { ShogiSprites } from "@tetraboard/shogi-ui/images";
import type { BoardAppearanceFamily } from "./boardAppearance";

type BoardAppearanceSettings = {
  profileId: string | null;
  select: (family: BoardAppearanceFamily, value: string) => void;
};

export type VerifiedBoardAppearance = BoardAppearanceSettings & {
  selected: string;
  expires: number;
  pending: boolean;
  assetsPending: boolean;
  shogiSprites?: ShogiSprites;
};

type VerificationModule = typeof import("./BoardAppearanceVerification");
const verificationModules = new WeakMap<object, VerificationModule>();
export const boardAppearanceVerification = (scope: object) => verificationModules.get(scope);
export async function loadBoardAppearanceVerification(scope: object) {
  const loaded =
    boardAppearanceVerification(scope) ?? (await import("./BoardAppearanceVerification"));
  verificationModules.set(scope, loaded);
  return loaded;
}

export const BoardAppearanceSettingsContext = createContext<
  | (BoardAppearanceSettings & {
      family: BoardAppearanceFamily;
      selected: string;
      pending: boolean;
      shogiSprites?: ShogiSprites;
      setBoardVisible: (visible: boolean) => void;
      setSettingsVisible: (visible: boolean) => void;
    })
  | null
>(null);

export function useBoardAppearanceSelection(): string {
  return useContext(BoardAppearanceSettingsContext)?.selected ?? "classic";
}

export function useBoardAppearancePending(): boolean {
  return useContext(BoardAppearanceSettingsContext)?.pending ?? false;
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
