import type { AppTheme } from "./appTheme.ts";

export type PageShell = {
  homeLabel?: string;
  theme?: AppTheme;
  background?: "lobby" | "none";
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
  footer = false,
}: PageShell = {}): Required<PageShell> {
  return { homeLabel, theme, background, footer };
}
