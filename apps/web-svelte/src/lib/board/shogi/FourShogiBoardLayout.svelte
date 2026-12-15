<script lang="ts">
  import type { EliminatedHands } from "@tetraboard/four-shogi";
  import type { FourShogiAction, Piece, Position, Side } from "@tetraboard/shogi-ui/types";

  import { boardImageUrl } from "@tetraboard/shogi-ui/board-image";
  import { useShogiAppearance } from "./context.ts";
  import RoomBoardGroup from "../RoomBoardGroup.svelte";
  import FourShogiHand from "./FourShogiHand.svelte";
  import ShogiBoardSquareLines from "./ShogiBoardSquareLines.svelte";
  import ShogiPiece from "./ShogiPiece.svelte";
  import { prepareShogiAssets } from "@tetraboard/shogi-ui/images";
  import ShogiPromotionChoice from "./ShogiPromotionChoice.svelte";
  import { shogiNotationSquare } from "@tetraboard/shogi-ui/notation";
  import { roomPromotion, type ShogiPromotionContext } from "./roomPromotion.svelte.ts";
  import { onDestroy, type Snippet } from "svelte";
  import { coordinatesFor, pointerSquare } from "./geometry.ts";
  import { boardMotion, type BoardMotionContext } from "../motion.svelte.ts";
  import {
    chooseDestination as resolveDestination,
    validPromotion,
    type Move,
    type Revision,
    type Editing,
    type PromotionController,
  } from "./interaction.ts";
  import {
    shogiAppearances,
    shogiActionChoices,
    shogiBoardPosition,
    shogiDragThresholdReached,
    shogiPieceDirection,
    shogiPieceNames,
    shogiPieceLiftClasses,
    shogiSamePosition,
    shogiSameSelection,
    shogiSideNames,
    shogiSidePlacement,
    shogiSides,
    shogiSquareName,
    type ShogiBoardView,
    type ShogiPieceDirection,
    type ShogiSelection,
  } from "@tetraboard/shogi-ui/presentation";

  type Selected = { selection: ShogiSelection; revision: Revision };
  type DragSource = {
    selection: ShogiSelection;
    kind: Piece["kind"];
    promoted: boolean;
    direction: ShogiPieceDirection;
    royalKing?: boolean;
  };
  type PointerTrace = DragSource & {
    pointerId: number;
    element: HTMLButtonElement;
    start: Position;
    moved: boolean;
    width: number;
    revision: Revision;
  };
  type Drag = DragSource & { point: Position; width: number };

  const boardSizing = [
    "[--shogi-board-margin:0.013]",
    "[--shogi-coordinate-space:calc(var(--shogi-board-width)_*_var(--shogi-board-margin))]",
    "[--shogi-piece-ratio:calc((1_-_2_*_var(--shogi-board-margin))_*_var(--shogi-piece-scale)_/_9)]",
    "[--shogi-piece-width:calc(var(--shogi-board-width)_*_var(--shogi-piece-ratio))]",
    "[--shogi-board-with-hands-ratio:calc(1_+_2_*_var(--shogi-piece-ratio)_*_148_/_140)]",
    "grid w-full min-h-full content-center justify-center gap-2 py-2",
  ].join(" ");

  const compactLayout =
    "[--shogi-compact-width:73cqw] [--shogi-compact-hand-space:40px] [@media(max-width:767px)]:[--shogi-compact-width:100cqw] [@media(max-width:767px)]:[--shogi-compact-hand-space:16px]";

  const coordinateLabelClasses =
    "pointer-events-none absolute grid place-items-center select-none font-semibold leading-none tabular-nums text-[length:var(--shogi-coordinate-space)]";

  const standardLayout = [
    "[--player-height:68px] [@media(max-width:767px)]:[--player-height:52px]",
    "[--shogi-fixed-height:72px] [@media(max-width:767px)]:[--shogi-fixed-height:32px]",
    "[--shogi-board-width:max(var(--board-min-size,160px),min(600px,100cqw,calc((100cqh_-_2_*_var(--player-height)_-_var(--shogi-fixed-height)_-_var(--board-status-space,0px))_/_var(--shogi-board-with-hands-ratio))))]",
    "[--seat-width:var(--shogi-board-width)] grid-cols-[var(--shogi-board-width)] grid-rows-[auto_auto_auto]",
    "[grid-template-areas:'top'_'board'_'bottom'] [@media(max-width:767px)]:gap-1 [@media(max-width:767px)]:py-1",
  ].join(" ");

  const fourPlayerLayout = [
    "[--player-height:60px] [@media(max-width:767px)]:[--player-height:48px]",
    "[--shogi-side-width:min(21cqw,220px)] [--seat-width:var(--shogi-side-width)] [@media(max-width:767px)]:[--seat-width:100%]",
    // 上下の各段では、カードと持ち駒のうち高い方が盤に使える高さを決めます。
    "[--shogi-available-height:calc(100cqh_-_32px_-_var(--board-status-space,0px))]",
    "[--shogi-board-width:max(0px,min(calc(100cqw_-_2_*_var(--shogi-side-width)_-_16px),calc(var(--shogi-available-height)_-_2_*_var(--player-height)),calc((var(--shogi-available-height)_-_2_*_14px)_/_var(--shogi-board-with-hands-ratio))))]",
    "[@media(max-width:767px)]:[--shogi-board-width:max(0px,min(100cqw,calc((100cqh_-_2_*_var(--player-height)_-_2_*_6px_-_4_*_2px_-_var(--board-status-space,0px))_/_var(--shogi-board-with-hands-ratio))))]",
    "grid-cols-[var(--shogi-side-width)_var(--shogi-board-width)_var(--shogi-side-width)] grid-rows-[auto_var(--shogi-board-width)_auto]",
    "[grid-template-areas:'top_top_top'_'left_board_right'_'bottom_bottom_bottom']",
    "[@media(max-width:767px)]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] [@media(max-width:767px)]:grid-rows-[auto_auto_auto]",
    "[@media(max-width:767px)]:[grid-template-areas:'left_top'_'board_board'_'bottom_right'] [@media(max-width:767px)]:gap-[2px] [@media(max-width:767px)]:content-start [@media(max-width:767px)]:py-0",
  ].join(" ");

  const groupClasses = {
    top: "[grid-area:top] w-fit justify-self-center flex-row-reverse items-center [@media(max-width:767px)]:w-full [@media(max-width:767px)]:flex-col",
    bottom:
      "[grid-area:bottom] w-fit justify-self-center flex-row items-center [@media(max-width:767px)]:w-full [@media(max-width:767px)]:flex-col-reverse",
    left: "[grid-area:left] flex-col items-end justify-start h-full [@media(max-width:767px)]:h-auto [@media(max-width:767px)]:items-center",
    right:
      "[grid-area:right] flex-col-reverse items-start justify-start h-full [@media(max-width:767px)]:h-auto [@media(max-width:767px)]:items-center",
  } as const;

  type FourShogiBoardLayoutProps = {
    boardRef?: HTMLDivElement;
    motion?: BoardMotionContext | null;
    highlights?: readonly { square: Position; tone: 0 | 1 | "hint" }[];
    game: ShogiBoardView;
    eliminatedHands?: EliminatedHands;
    pendingAction?: FourShogiAction;
    viewerSide: Side;
    interactionSide?: Side;
    revision: Revision;
    canPlay: boolean;
    promotionContext?: ShogiPromotionContext;
    promotionController?: PromotionController;
    editing?: Editing;
    legalActions: readonly FourShogiAction[];
    threePlayerAttackForbiddenActions?: readonly FourShogiAction[];
    checkState?: Readonly<Partial<Record<Side, boolean>>>;
    onAction(action: FourShogiAction): boolean | void;
    playerCards: Readonly<Partial<Record<Side, Snippet>>>;
    standard?: boolean;
    compact?: boolean;
    formationNotice?: string;
    onFormationNoticeDismiss?: () => void;
  };

  let {
    boardRef = $bindable(),
    motion,
    highlights = [],
    game,
    eliminatedHands = {},
    standard = false,
    compact = false,
    pendingAction,
    viewerSide,
    interactionSide = viewerSide,
    revision,
    canPlay,
    promotionController,
    promotionContext,
    editing,
    legalActions,
    threePlayerAttackForbiddenActions = [],
    checkState,
    onAction,
    playerCards,
    formationNotice,
    onFormationNoticeDismiss,
  }: FourShogiBoardLayoutProps = $props();

  const context = useShogiAppearance();
  const appearance = $derived(shogiAppearances[context().id]);
  let grid = $state<HTMLDivElement>();
  $effect(() => {
    void prepareShogiAssets(standard);
  });
  let surface = $state<HTMLDivElement>();
  $effect(() => {
    boardRef = context().boardPlaceholder ? undefined : surface;
    return () => { boardRef = undefined; };
  });
  boardMotion(
    () => boardRef,
    () => ({
      context: motion,
      orientation: viewerSide,
      cells: game.board.map((row) =>
        row.map((piece) => piece && `${piece.id}:${piece.side}:${piece.kind}:${piece.promoted}`),
      ),
      destination: pendingAction?.to ?? game.lastMove?.action.to,
      optimistic: pendingAction !== undefined,
    }),
  );
  let trace: PointerTrace | null = null;
  let suppressClick = false;
  let sent = false;
  let selected = $state.raw<Selected | null>(null);
  let drag = $state.raw<Drag | null>(null);
  const eliminated = $derived(game.eliminations.map((entry) => entry.side));
  const enabled = $derived(
    canPlay &&
      game.status === "playing" &&
      !editing &&
      game.turn === interactionSide &&
      !eliminated.includes(interactionSide),
  );
  const selectableActions = $derived([...legalActions, ...threePlayerAttackForbiddenActions]);
  let pending = $state.raw<{ scope: string; choices: Move[] } | null>(null);
  const scope = $derived(`${revision}:${interactionSide}`);
  const local: PromotionController = {
    get choices() {
      return pending &&
        enabled &&
        pending.scope === scope &&
        validPromotion(pending.choices, legalActions)
        ? pending.choices
        : null;
    },
    open(actions) {
      pending = { scope, choices: actions.filter((action) => action.type === "movePiece") };
    },
    clear() {
      pending = null;
    },
  };
  $effect.pre(() => {
    if (pending && !local.choices) pending = null;
  });
  const room = roomPromotion(
    () => promotionContext,
    () => legalActions,
    () => enabled,
  );
  const promotion = $derived(promotionController ?? (promotionContext ? room : local));
  const promotionChoices = $derived(promotion.choices);
  const selection = $derived(
    enabled && selected?.revision === revision
      ? selected.selection
      : promotionChoices
        ? { type: "movePiece" as const, from: promotionChoices[0]!.from }
        : null,
  );

  $effect.pre(() => {
    void [revision, viewerSide, interactionSide, enabled];
    sent = false;
    selected = null;
    suppressClick = trace !== null;
    resetPointer();
  });
  onDestroy(resetPointer);
  function resetPointer(): void {
    const active = trace;
    trace = null;
    if (active?.element.hasPointerCapture(active.pointerId)) {
      active.element.releasePointerCapture(active.pointerId);
    }
    drag = null;
  }

  function cancelSelection(restoreFocus = false): void {
    if (restoreFocus && promotionChoices) {
      const from = promotionChoices[0]!.from;
      grid
        ?.querySelector<HTMLButtonElement>(`[data-square="${shogiSquareName(from)}"]`)
        ?.focus({ preventScroll: true });
    }
    promotion.clear();
    resetPointer();
    selected = null;
  }

  function onEscape(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    const active = trace !== null;
    if (promotionChoices) event.preventDefault();
    cancelSelection(true);
    suppressClick = active;
  }
  function consumeClick(): boolean {
    if (!suppressClick) return false;
    suppressClick = false;
    return true;
  }

  function select(next: ShogiSelection): void {
    if (!enabled || consumeClick()) return;
    onFormationNoticeDismiss?.();
    selected =
      selection && shogiSameSelection(selection, next) ? null : { selection: next, revision };
  }

  function send(action: FourShogiAction): void {
    if (!enabled || sent) return;
    sent = true;
    cancelSelection();
    if (onAction(action) === false) sent = false;
  }

  function chooseDestination(source: ShogiSelection, to: Position): void {
    if (!enabled) return;
    onFormationNoticeDismiss?.();
    resolveDestination(legalActions, source, to, promotion, send);
  }
  function onSquareClick(position: Position, canSelect: boolean): void {
    if (consumeClick() || !enabled) return;
    if (selection && shogiActionChoices(legalActions, selection, position).length > 0) {
      chooseDestination(selection, position);
    } else if (canSelect) {
      select({ type: "movePiece", from: position });
    }
  }

  function startPointer(
    event: PointerEvent & { currentTarget: HTMLButtonElement },
    source: DragSource,
  ): void {
    if (!enabled || event.button !== 0 || !event.isPrimary || promotionChoices) return;
    onFormationNoticeDismiss?.();
    suppressClick = false;
    const image = event.currentTarget.querySelector("img");
    trace = {
      ...source,
      pointerId: event.pointerId,
      element: event.currentTarget,
      start: { x: event.clientX, y: event.clientY },
      moved: false,
      width: image ? Number.parseFloat(getComputedStyle(image).width) || image.clientWidth : 30,
      revision,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function movePointer(event: PointerEvent & { currentTarget: HTMLButtonElement }): void {
    const active = trace;
    if (!active || active.pointerId !== event.pointerId || active.revision !== revision || !enabled)
      return;
    const point = { x: event.clientX, y: event.clientY };
    if (!active.moved && !shogiDragThresholdReached(active.start, point)) return;
    active.moved = true;
    event.preventDefault();
    selected = { selection: active.selection, revision };
    drag = { ...active, point };
  }

  function endPointer(event: PointerEvent & { currentTarget: HTMLButtonElement }): void {
    const active = trace;
    if (!active || active.pointerId !== event.pointerId) return;
    resetPointer();
    if (!active.moved) return;
    suppressClick = true;
    if (!enabled || active.revision !== revision || !grid) return;
    const target = pointerSquare(grid, event);
    if (target) chooseDestination(active.selection, target);
  }
  function cancelPointer(): void {
    suppressClick = true;
    cancelSelection();
  }

  function lostPointer(): void {
    if (trace) cancelPointer();
  }

  const lastAction = $derived(game.lastMove?.action);
  const layoutPieceScale = $derived(
    standard ? shogiAppearances.classic.standardScale : shogiAppearances.classic.fourPlayerScale,
  );
  const pieceScale = $derived(standard ? appearance.standardScale : appearance.fourPlayerScale);

  const coordinates = $derived(coordinatesFor(viewerSide));
  const sides: readonly Side[] = $derived(standard ? ["south", "north"] : shogiSides);
  const compactStyle =
    "--shogi-compact-height-width:max(0px, calc((var(--shogi-compact-height) - var(--shogi-compact-hand-space)) / var(--shogi-board-with-hands-ratio)));--shogi-board-width:min(var(--shogi-compact-width), var(--shogi-compact-height-width, var(--shogi-compact-width)));--shogi-side-width:max(0px, calc(13cqw - 8px));gap:0;padding-block:0";
</script>

<svelte:window onkeydown={onEscape} />
{#snippet hand(
  side: Side,
  direction: ShogiPieceDirection,
  vertical = false,
  reverseOrder?: boolean,
  compactHand = false,
)}
  {@const availableKinds =
    enabled && side === interactionSide
      ? selectableActions.flatMap((action) =>
          action.type === "dropPiece" ? [action.pieceKind] : [],
        )
      : []}
  <FourShogiHand
    hand={(!standard && eliminated.includes(side)
      ? (eliminatedHands[side] ?? game.hands[side])
      : game.hands[side]) ?? {}}
    {standard}
    compact={compactHand}
    label={`${standard ? (side === "south" ? "先手" : "後手") : shogiSideNames[side]}の持ち駒`}
    {direction}
    {reverseOrder}
    {vertical}
    selectedKind={side === interactionSide && selection?.type === "dropPiece"
      ? selection.pieceKind
      : null}
    {availableKinds}
    draggingKind={side === interactionSide && drag?.selection.type === "dropPiece"
      ? drag.selection.pieceKind
      : null}
    onSelect={(kind, event) => {
      if (!availableKinds.includes(kind)) return;
      if (event.detail === 0) suppressClick = false;
      select({ type: "dropPiece", pieceKind: kind });
    }}
    onPointerDown={(event, kind) =>
      availableKinds.includes(kind) &&
      startPointer(event, {
        selection: { type: "dropPiece", pieceKind: kind },
        kind,
        promoted: false,
        direction,
      })}
    onPointerMove={movePointer}
    onPointerUp={endPointer}
    onPointerCancel={cancelPointer}
    onLostPointerCapture={lostPointer}
  />
{/snippet}
{#snippet board()}
  <RoomBoardGroup
    data-testid="shogi-board-layout"
    style={`--shogi-piece-scale:${layoutPieceScale};${compact ? compactStyle : ""}`}
    class={`${boardSizing} ${standard ? standardLayout : fourPlayerLayout}${compact ? ` ${compactLayout}` : ""}`}
  >
    {#each sides as side (side)}
      {@const placement = shogiSidePlacement(side, viewerSide)}
      {@const direction = shogiPieceDirection(side, viewerSide)}
      {@const vertical = placement === "left" || placement === "right"}
      {@const reverseMobileHandOrder = placement === "left" || placement === "top"}
      <div
        data-side={side}
        data-board-position={placement}
        class={`flex min-w-0 gap-[6px] [@media(max-width:767px)]:gap-[2px] ${standard ? (placement === "top" ? "flex-col w-full items-center [grid-area:top]" : "flex-col-reverse w-full items-center [grid-area:bottom]") : groupClasses[placement]}`}
      >
        <div class="w-[var(--seat-width)] shrink-0 min-w-0">{@render playerCards[side]?.()}</div>
        <div
          class={standard
            ? "flex w-full justify-center"
            : "hidden shrink-0 min-w-0 [@media(min-width:768px)]:flex justify-center"}
        >
          {@render hand(side, direction, vertical)}
        </div>
        {#if !standard}
          <div class="flex w-full justify-center [@media(min-width:768px)]:hidden">
            {@render hand(side, direction, false, reverseMobileHandOrder, compact)}
          </div>
        {/if}
      </div>
    {/each}
    <div
      bind:this={surface}
      data-testid={context().boardPlaceholder ? undefined : "shogi-board"}
      class="[grid-area:board] relative w-[var(--shogi-board-width)] aspect-square place-self-center bg-cover bg-center shadow-[0_8px_24px_#71531c25]"
      style:background-color={context().boardPlaceholder ? null : appearance.face}
      style:background-image={!context().boardPlaceholder && context().id === "classic"
        ? `url("${boardImageUrl}")`
        : null}
      role={context().boardPlaceholder ? undefined : "group"}
      aria-label={context().boardPlaceholder
        ? undefined
        : standard
          ? "将棋の盤面"
          : "四人将棋の盤面"}
    >
      {#if context().boardPlaceholder}
        {@render context().boardPlaceholder?.()}
      {:else}
        <div
          bind:this={grid}
          style:--shogi-piece-width={"calc(var(--shogi-board-width) * var(--shogi-square-piece-ratio))"}
          style:--shogi-square-piece-ratio={`calc((1 - 2 * var(--shogi-board-margin)) * ${pieceScale} / 9)`}
          style:--shogi-square-hover={appearance.hover}
          style:--shogi-last-to={appearance.lastTo}
          class="absolute inset-[calc(var(--shogi-board-margin)*100%)] isolate grid grid-cols-9 grid-rows-9"
        >
          <div
            aria-hidden="true"
            data-testid="shogi-coordinates-top"
            style:color={appearance.coordinates}
            class={`${coordinateLabelClasses} bottom-full left-0 h-[var(--shogi-coordinate-space)] w-full grid-cols-9`}
          >
            {#each coordinates as { top }}
              <span>{top}</span>{/each}
          </div>
          <div
            aria-hidden="true"
            data-testid="shogi-coordinates-right"
            style:color={appearance.coordinates}
            class={`${coordinateLabelClasses} top-0 left-full h-full w-[var(--shogi-coordinate-space)] grid-rows-9`}
          >
            {#each coordinates as { right }}
              <span>{right}</span>{/each}
          </div>
          {#each Array(81) as _, index}
            {@const x = index % 9}
            {@const y = Math.floor(index / 9)}
            {@const position = shogiBoardPosition({ x, y }, viewerSide)}
            {@const squareName = shogiSquareName(position)}
            {@const highlightBounds = `absolute top-px left-px ${x === 8 ? "right-px" : "right-0"} ${y === 8 ? "bottom-px" : "bottom-0"} pointer-events-none`}
            {@const tutorialHighlight = highlights.findLast((entry) =>
              shogiSamePosition(entry.square, position),
            )}
            {@const piece = game.board[position.y]![position.x] ?? null}
            {@const dead = !standard && piece !== null && eliminated.includes(piece.side)}
            {@const canSelect =
              enabled &&
              piece?.side === interactionSide &&
              selectableActions.some(
                (action) => action.type === "movePiece" && shogiSamePosition(action.from, position),
              )}
            {@const choices = selection
              ? shogiActionChoices(legalActions, selection, position)
              : []}
            {@const destination = enabled && choices.length > 0}
            {@const forbiddenDestination =
              enabled &&
              !destination &&
              selection !== null &&
              shogiActionChoices(threePlayerAttackForbiddenActions, selection, position).length > 0}
            {@const selectedSquare =
              (selection?.type === "movePiece" && shogiSamePosition(selection.from, position)) ||
              !!(editing?.selected && shogiSamePosition(editing.selected, position))}
            {@const lastFrom =
              lastAction?.type === "movePiece" && shogiSamePosition(lastAction.from, position)}
            {@const lastTo = lastAction && shogiSamePosition(lastAction.to, position)}
            {@const pendingTo = pendingAction && shogiSamePosition(pendingAction.to, position)}
            {@const dragging =
              drag?.selection.type === "movePiece" &&
              shogiSamePosition(drag.selection.from, position)}
            {@const checked = piece?.kind === "king" && !dead && checkState?.[piece.side]}
            {@const highlight = checked
              ? appearance.check
              : selectedSquare
                ? appearance.selection
                : lastFrom
                  ? appearance.lastFrom
                  : null}
            {@const dot = forbiddenDestination ? appearance.forbidden : appearance.legal}
            {@const pieceLabel = piece
              ? `${shogiSideNames[piece.side]}の${piece.kind === "king" && dead ? "裏王" : piece.promoted ? (piece.kind === "rook" ? "龍" : piece.kind === "bishop" ? "馬" : piece.kind === "silver" ? "成銀" : piece.kind === "knight" ? "成桂" : piece.kind === "lance" ? "成香" : "と金") : shogiPieceNames[piece.kind]}`
              : "空き"}
            <button
              type="button"
              disabled={!editing && !canSelect && !destination}
              data-square={squareName}
              data-selected={selectedSquare || undefined}
              data-legal-destination={destination || undefined}
              data-three-player-attack-forbidden={forbiddenDestination || undefined}
              data-last-move={lastTo ? "to" : lastFrom ? "from" : undefined}
              data-pending-move={pendingTo || undefined}
              data-check={checked || undefined}
              data-dragging={dragging || undefined}
              aria-label={`${squareName}：${pieceLabel}${dead && piece?.kind !== "king" ? "、脱落した駒" : ""}${canSelect ? "、選択できます" : ""}${destination ? "、移動できます" : ""}${forbiddenDestination ? "、三人攻撃のため着手できません" : ""}${checked ? "、王手" : ""}${lastFrom ? "、直前の移動元" : ""}${lastTo ? "、直前の移動先" : ""}${pendingTo ? "、未確定の移動先" : ""}、棋譜座標${shogiNotationSquare(position)}`}
              aria-pressed={!!selectedSquare}
              class={`group/shogi-piece relative grid place-items-center min-w-0 min-h-0 w-full h-full p-0 rounded-none border-0 bg-transparent focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-[-3px] ${canSelect ? "touch-none" : "touch-auto"}${canSelect || destination || editing ? " cursor-pointer" : " cursor-default"}`}
              onclick={(event) => {
                if (event.detail === 0) suppressClick = false;
                if (editing) editing.onSelect(position);
                else onSquareClick(position, !!canSelect);
              }}
              onpointerdown={(event) => {
                if (piece && canSelect)
                  startPointer(event, {
                    selection: { type: "movePiece", from: position },
                    kind: piece.kind,
                    promoted: piece.promoted,
                    direction: shogiPieceDirection(piece.side, viewerSide),
                    royalKing: standard && piece.side === "south",
                  });
              }}
              onpointermove={movePointer}
              onpointerup={endPointer}
              onpointercancel={cancelPointer}
              onlostpointercapture={lostPointer}
            >
              {#if pendingTo}
                <span
                  aria-hidden="true"
                  class={`${highlightBounds} box-border border-2 border-dashed`}
                  style:border-color={appearance.pending}
                ></span>
              {/if}
              <span
                aria-hidden="true"
                data-testid="shogi-square-highlight"
                style:background-color={highlight?.fill}
                style:--shogi-highlight-border={highlight?.border}
                class={`${highlightBounds}${highlight?.border ? " shadow-[inset_0_0_0_2px_var(--shogi-highlight-border)]" : ""}${!highlight && (canSelect || destination) ? " group-hover/shogi-piece:bg-(--shogi-square-hover)" : ""}${lastTo ? " ring-[3px] ring-inset ring-(--shogi-last-to)" : ""}`}
              ></span>
              {#if piece}
                <span
                  style:opacity={dead && piece.kind !== "king"
                    ? appearance.eliminatedOpacity
                    : undefined}
                  class={`relative pointer-events-none ${dragging ? "invisible" : canSelect || selectedSquare ? shogiPieceLiftClasses(!!selectedSquare) : ""}`}
                >
                  <span data-board-piece={`${position.x},${position.y}`} class="block">
                    <ShogiPiece
                      royalKing={standard && piece.side === "south"}
                      kind={piece.kind}
                      promoted={piece.promoted}
                      deadKing={piece.kind === "king" && dead}
                      direction={shogiPieceDirection(piece.side, viewerSide)}
                    />
                  </span>
                </span>
              {/if}
              {#if destination || forbiddenDestination}
                <span
                  aria-hidden="true"
                  class="absolute size-[18%] rounded-full ring-1 ring-(--shogi-dot-border) pointer-events-none"
                  style:background-color={dot.fill}
                  style:--shogi-dot-border={dot.border}
                ></span>
              {/if}
              <ShogiBoardSquareLines {x} {y} />
              {#if tutorialHighlight}
                {@const color =
                  tutorialHighlight.tone === "hint"
                    ? "#a21caf"
                    : tutorialHighlight.tone === 0
                      ? "#075fc5"
                      : "#ae3a00"}
                <span
                  aria-hidden="true"
                  data-tutorial-highlight={tutorialHighlight.tone}
                  class={`${highlightBounds} z-10 box-border border-[3px]`}
                  style:border-color={color}
                  style:background-color={color + "33"}
                ></span>
              {/if}
            </button>
          {/each}
          {#if formationNotice && !selection && !drag && !promotionChoices}
            {#key formationNotice}
              <div
                role="status"
                aria-live="polite"
                aria-atomic="true"
                data-testid="shogi-formation-notice"
                class="absolute left-1/2 top-[83.333333%] z-10 -translate-x-1/2 -translate-y-1/2 pointer-events-none select-none whitespace-nowrap rounded-lg bg-[#3d291ee6] px-[0.5em] py-[0.25em] text-white shadow-md text-[clamp(0px,calc(var(--shogi-board-width)_*_0.047),24px)] motion-safe:animate-[shogi-formation-fade_2s_ease-in-out_both]"
              >
                {formationNotice}
              </div>
            {/key}{/if}
        </div>
      {/if}
    </div>
    {#if drag}
      <div
        aria-hidden="true"
        data-testid="shogi-drag-ghost"
        class="fixed z-[100] pointer-events-none opacity-85 drop-shadow-[0_4px_4px_#54361870]"
        style:left={`${drag.point.x - drag.width / 2}px`}
        style:top={`${drag.point.y - (drag.width * 148) / 140 / 2}px`}
        style:--shogi-piece-width={`${drag.width}px`}
      >
        <ShogiPiece
          kind={drag.kind}
          promoted={drag.promoted}
          direction={drag.direction}
          royalKing={drag.royalKing}
        />
      </div>
    {/if}
    {#if promotionChoices}
      <ShogiPromotionChoice
        choices={promotionChoices}
        kind={game.board[promotionChoices[0]!.from.y]![promotionChoices[0]!.from.x]!.kind}
        {viewerSide}
        {interactionSide}
        {grid}
        {pieceScale}
        onChoose={send}
      />
    {/if}
  </RoomBoardGroup>
{/snippet}
{#if compact}
  <div
    class="size-full [container-type:size] [@media(max-width:767px)]:h-auto [@media(max-width:767px)]:[container-type:inline-size]"
  >
    {@render board()}
  </div>
{:else}{@render board()}{/if}
