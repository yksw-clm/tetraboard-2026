import type { GameId } from "@tetraboard/protocol/games";
import type { AppTheme } from "./appTheme.ts";

export type PageShell = {
  homeLabel?: string;
  theme?: AppTheme;
  background?: "lobby" | "page" | "none";
  /** 起動前のナビに載せるゲーム。false のときは最初から共通ヘッダーを表示します。 */
  initialNavigation?: GameId | false;
  ownMain?: boolean;
  footer?: boolean;
};

declare global {
  namespace App {
    interface PageData {
      shell?: PageShell;
    }
  }
}

export function pageShell({
  homeLabel = "TetraBoard 総合ロビー",
  theme = "default",
  background = "none",
  initialNavigation = false,
  ownMain = false,
  footer = false,
}: PageShell = {}): Required<PageShell> {
  return { homeLabel, theme, background, initialNavigation, ownMain, footer };
}
