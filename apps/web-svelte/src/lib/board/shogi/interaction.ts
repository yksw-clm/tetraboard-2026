import type { FourShogiAction, Position } from "@tetraboard/shogi-ui/types";
import { shogiActionChoices, type ShogiSelection } from "@tetraboard/shogi-ui/presentation";

export type Move = Extract<FourShogiAction, { type: "movePiece" }>;
export type PromotionController = {
  choices: readonly Move[] | null;
  open(actions: readonly FourShogiAction[]): void;
  clear(): void;
};
export type Editing = { selected: Position | null; onSelect(position: Position): void };
export type Revision = number | string;

export function validPromotion(
  choices: readonly Move[] | null,
  actions: readonly FourShogiAction[],
) {
  return (
    choices?.length === 2 &&
    choices.every((choice) =>
      actions.some((action) => JSON.stringify(action) === JSON.stringify(choice)),
    )
  );
}

export function chooseDestination(
  actions: readonly FourShogiAction[],
  selection: ShogiSelection,
  to: Position,
  promotion: PromotionController,
  send: (action: FourShogiAction) => void,
) {
  const choices = shogiActionChoices(actions, selection, to);
  if (choices.length === 1) send(choices[0]!);
  else if (choices.length > 1) promotion.open(choices);
}
