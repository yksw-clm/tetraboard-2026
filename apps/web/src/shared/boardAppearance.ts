import { isShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
import { isGomokuAppearanceId } from "./gomokuAppearance";
import { reversiAppearanceLabels } from "./reversiAppearance";

const validators = {
  shogi: isShogiAppearanceId,
  gomoku: isGomokuAppearanceId,
  reversi: (value: unknown) =>
    typeof value === "string" && Object.hasOwn(reversiAppearanceLabels, value),
};

export type BoardAppearanceFamily = keyof typeof validators;

export function isBoardAppearanceId(
  family: BoardAppearanceFamily,
  value: unknown,
): value is string {
  return validators[family](value);
}
