import { getContext, onMount, setContext } from "svelte";
import type { GameId } from "@tetraboard/protocol/games";
import type { AppTheme } from "./appTheme.ts";

export type PageShell = {
  homeTo?: string;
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
      loginProviderReturn?: ReturnType<
        typeof import("./client/loginProviders.ts").loginProviderReturn
      >;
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
  ...options
}: PageShell = {}) {
  return { ...options, homeLabel, theme, background, initialNavigation, ownMain, footer };
}

const fullscreenKey = Symbol();
type Fullscreen = { active: boolean };

export function provideFullscreen(state: Fullscreen) {
  setContext(fullscreenKey, state);
}

// 起動後の再取得で全画面表示に切り替わる場合も、ページを離れたら元に戻します。
export function useFullscreen() {
  const state = getContext<Fullscreen | undefined>(fullscreenKey);
  onMount(() => {
    if (!state) return;
    state.active = true;
    return () => {
      state.active = false;
    };
  });
}
