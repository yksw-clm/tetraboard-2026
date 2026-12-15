import type { FourShogiAction, Position, Side } from "@tetraboard/shogi-ui/types";
import { shogiActionChoices } from "@tetraboard/shogi-ui/presentation";
import type { PromotionController } from "./interaction.ts";

type Scope = {
  instanceId: string;
  playerId: string;
  roundId: string;
  positionRevision: number;
  side: Side;
};
export type ShogiPromotionContext = Scope & { confirmed: boolean };
type Intent = Scope & { from: Position; to: Position };

function validSquare(square: Position) {
  return (
    square &&
    Object.keys(square).length === 2 &&
    [square.x, square.y].every((n) => Number.isInteger(n) && n >= 0 && n < 9)
  );
}
function read(key: string) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const value: Intent = JSON.parse(raw);
    return validSquare(value.from) && validSquare(value.to) ? value : null;
  } catch {
    return null;
  }
}
function save(key: string | undefined, intent: Intent | null) {
  if (!key) return;
  try {
    if (intent) sessionStorage.setItem(key, JSON.stringify(intent));
    else sessionStorage.removeItem(key);
  } catch {
    // 保存できなくても、その場では成りを選べるようにします。
  }
}
export function roomPromotion(
  getContext: () => ShogiPromotionContext | undefined,
  getLegalActions: () => readonly FourShogiAction[],
  enabled: () => boolean,
): PromotionController {
  const context = $derived(getContext());
  const key = $derived(
    context ? `tetraboard:shogi-promotion:${context.instanceId}:${context.playerId}` : undefined,
  );
  let previous: string | undefined;
  let intent = $state.raw<Intent | null>(null);
  $effect.pre(() => {
    if (key === previous) return;
    save(previous, null);
    previous = key;
    intent = key ? read(key) : null;
    if (!intent) save(key, null);
  });
  const matches = $derived(
    context &&
      intent &&
      intent.instanceId === context.instanceId &&
      intent.playerId === context.playerId &&
      intent.roundId === context.roundId &&
      intent.positionRevision === context.positionRevision &&
      intent.side === context.side,
  );
  const choices = $derived(
    matches && intent
      ? shogiActionChoices(
          getLegalActions(),
          { type: "movePiece", from: intent.from },
          intent.to,
        ).filter((action) => action.type === "movePiece")
      : [],
  );
  const valid = $derived(
    choices.length === 2 && choices.some((a) => a.promote) && choices.some((a) => !a.promote),
  );
  function clear() {
    intent = null;
    save(key, null);
  }
  $effect.pre(() => {
    // 再接続中は、同じ局面の合法手が確定するまで破棄を待ちます。
    if (intent && (!matches || (context?.confirmed && !valid))) clear();
  });
  return {
    get choices() {
      return enabled() && context?.confirmed && valid ? choices : null;
    },
    open(actions) {
      const move = actions.find((action) => action.type === "movePiece");
      if (!context || !move) return;
      const { instanceId, playerId, roundId, positionRevision, side } = context;
      intent = {
        instanceId,
        playerId,
        roundId,
        positionRevision,
        side,
        from: move.from,
        to: move.to,
      };
      save(key, intent);
    },
    clear,
  };
}
