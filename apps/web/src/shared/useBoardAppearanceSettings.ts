import { createContext, useContext, useEffect, useLayoutEffect } from "react";
import type { ShogiSprites } from "@tetraboard/shogi-ui/images";
import type { BoardAppearanceFamily } from "./boardAppearance";

type BoardAppearanceSettings = {
  profileId: string | null;
  select: (family: BoardAppearanceFamily, value: string) => void;
};

export type BoardAppearanceDisplay = {
  selected: string;
  shogiSprites?: ShogiSprites;
};

export type VerifiedBoardAppearance = BoardAppearanceSettings & {
  appearance: BoardAppearanceDisplay;
  expires: number;
  pending: boolean;
  checking: boolean;
  assetsPending: boolean;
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
      setBoardVisible: (visible: boolean) => void;
      setSettingsVisible: (visible: boolean) => void;
    })
  | null
>(null);

export const BoardAppearanceDisplayContext = createContext<
  (BoardAppearanceDisplay & { pending: boolean; reportApplied?: () => void }) | null
>(null);

export function useReportBoardAppearance(visible: boolean) {
  const reportApplied = useContext(BoardAppearanceDisplayContext)?.reportApplied;
  useLayoutEffect(() => {
    if (visible) reportApplied?.();
  }, [reportApplied, visible]);
}

export function useBoardAppearanceSelection(): string {
  return useContext(BoardAppearanceDisplayContext)?.selected ?? "classic";
}

export function useBoardAppearancePending(): boolean {
  return useContext(BoardAppearanceDisplayContext)?.pending ?? false;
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
