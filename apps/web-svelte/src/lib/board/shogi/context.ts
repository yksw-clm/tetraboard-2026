import { getContext, setContext, type Snippet } from "svelte";
import { classicSprites, type ShogiSprites } from "@tetraboard/shogi-ui/images";
import type { ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";

type Appearance = {
  id: ShogiAppearanceId;
  sprites: ShogiSprites;
  onPieceError?: () => void;
  boardPlaceholder?: Snippet;
};
const appearanceKey = Symbol();
const classic: Appearance = { id: "classic", sprites: classicSprites };
export function provideAppearance(get: () => Appearance) {
  setContext(appearanceKey, get);
}
export function useShogiAppearance() {
  return getContext<() => Appearance>(appearanceKey) ?? (() => classic);
}

type BoardStatus = { status?: Snippet; overlay?: Snippet };
const statusKey = Symbol();
export function provideBoardStatus(value: BoardStatus) {
  setContext(statusKey, value);
}
export function boardStatus() {
  return getContext<BoardStatus>(statusKey) ?? {};
}

// 見本を並べる場合だけ、成りの選択をそれぞれの盤の中に収めます。
export const promotionContainer = Symbol();
