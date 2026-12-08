import type { BoardAppearanceFamily } from "../boardAppearance";

export const boardAppearanceHeadings = {
  shogi: "将棋の盤と駒",
  reversi: "リバーシの盤と石",
  gomoku: "五目並べの盤と石",
} satisfies Record<BoardAppearanceFamily, string>;
export const boardAppearanceFamilies = Object.keys(
  boardAppearanceHeadings,
) as BoardAppearanceFamily[];
export const boardAppearanceGroupsClass = "mt-3 grid gap-3 empty:hidden";
export const appearanceGroupClass =
  "@container flex flex-col flex-nowrap gap-2 border-t border-line pt-3";
export const appearanceHeadingClass = "text-sm font-[650] text-ink";
export const appearanceOptionsClass = "grid grid-cols-3 gap-0.5";
export const appearanceOptionClass =
  "inline-flex w-full flex-col items-center gap-1 rounded-control py-1 text-sm font-medium";
