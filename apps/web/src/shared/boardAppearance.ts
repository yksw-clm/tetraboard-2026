import { isShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
import { reversiAppearanceLabels } from "./reversiAppearance";

const validators = {
  shogi: isShogiAppearanceId,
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
