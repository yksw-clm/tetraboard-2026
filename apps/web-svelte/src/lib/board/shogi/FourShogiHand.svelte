<script lang="ts">
  import type { Hand, HandPieceKind } from "@tetraboard/shogi-ui/types";
  import { useShogiAppearance } from "./context.ts";
  import { shogiAppearances } from "@tetraboard/shogi-ui/presentation";
  import ShogiPiece from "./ShogiPiece.svelte";
  import {
    shogiPieceNames,
    shogiPieceLiftClasses,
    type ShogiPieceDirection,
  } from "@tetraboard/shogi-ui/presentation";

  let {
    hand,
    label,
    direction,
    reverseOrder = direction === "down" || direction === "left",
    vertical = false,
    standard = false,
    compact = false,
    selectedKind,
    availableKinds,
    draggingKind,
    onSelect,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onLostPointerCapture,
  }: {
    hand: Hand;
    label: string;
    direction: ShogiPieceDirection;
    reverseOrder?: boolean;
    vertical?: boolean;
    standard?: boolean;
    compact?: boolean;
    selectedKind: HandPieceKind | null;
    availableKinds: readonly HandPieceKind[];
    draggingKind: HandPieceKind | null;
    onSelect: (kind: HandPieceKind, event: MouseEvent) => void;
    onPointerDown: (
      event: PointerEvent & { currentTarget: HTMLButtonElement },
      kind: HandPieceKind,
    ) => void;
    onPointerMove: (event: PointerEvent & { currentTarget: HTMLButtonElement }) => void;
    onPointerUp: (event: PointerEvent & { currentTarget: HTMLButtonElement }) => void;
    onPointerCancel: () => void;
    onLostPointerCapture: () => void;
  } = $props();
  const context = useShogiAppearance();
  const appearance = $derived(shogiAppearances[context().id]);
  const order: readonly HandPieceKind[] = $derived(
    standard
      ? ["pawn", "lance", "knight", "silver", "gold", "bishop", "rook"]
      : ["pawn", "silver", "gold", "rook"],
  );
  const pieceWidth = $derived(
    standard || compact
      ? "w-[calc(var(--shogi-piece-width)_+_4px)]"
      : "w-[calc(var(--shogi-piece-width)_+_6px)]",
  );
  const centeredHand = $derived(
    compact
      ? "justify-center min-w-0 flex-wrap"
      : "justify-center min-w-[calc(4_*_var(--shogi-piece-width)_+_38px)]",
  );
  const layoutClasses = $derived(
    vertical
      ? "flex-col min-w-[calc(var(--shogi-piece-width)_+_14px)] min-h-[calc(4_*_var(--shogi-piece-width)_*_148_/_140_+_38px)]"
      : `flex-row min-h-[calc(var(--shogi-piece-width)_*_148_/_140_+_14px)] ${standard ? `w-[var(--shogi-board-width)] ${direction === "up" ? "justify-start" : "justify-end"}` : centeredHand}`,
  );
</script>

<div
  role="group"
  aria-label={label}
  data-testid="shogi-hand"
  data-hand-direction={direction}
  style:--shogi-hand-base-width="var(--shogi-piece-width)"
  style:--shogi-hand-hover={appearance.handHover}
  style:--shogi-hand-selection={appearance.handSelection.fill}
  style:--shogi-hand-selection-border={appearance.handSelection.border}
  class={`flex ${layoutClasses} [@media(max-width:767px)]:w-full [@media(max-width:767px)]:min-h-[calc(var(--shogi-piece-width)_*_148_/_140_+_6px)] gap-[2px] rounded-[6px] border border-solid border-[#a77b37] bg-[#d9b676] p-[3px] [@media(max-width:767px)]:py-px shadow-[inset_0_1px_3px_#72451020] bg-[repeating-linear-gradient(95deg,#8c582915_0px,#8c582915_1px,transparent_1px,transparent_7px)]`}
>
  {#each reverseOrder ? order.toReversed() : order as kind (kind)}
    {@const count = hand[kind]}
    {#if count}
      {@const available = availableKinds.includes(kind)}
      {@const selected = selectedKind === kind}
      <button
        type="button"
        disabled={!available}
        aria-label={`${label}、${shogiPieceNames[kind]}${count}枚${available ? "、選択できます" : ""}`}
        aria-pressed={selected}
        data-hand-kind={kind}
        data-dragging={draggingKind === kind || undefined}
        class={`group/shogi-piece relative grid shrink-0 place-items-center ${pieceWidth} h-[calc(var(--shogi-piece-width)_*_148_/_140_+_6px)] [@media(max-width:767px)]:h-[calc(var(--shogi-piece-width)_*_148_/_140_+_2px)] p-0 rounded-[4px] border-0 bg-transparent focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-[-2px] ${available ? "touch-none cursor-pointer enabled:hover:bg-(--shogi-hand-hover)" : "touch-auto cursor-default"}${selected ? " ring-2 ring-inset ring-(--shogi-hand-selection-border) bg-(--shogi-hand-selection)" : ""}`}
        onclick={(event) => onSelect(kind, event)}
        onpointerdown={(event) => onPointerDown(event, kind)}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointercancel={onPointerCancel}
        onlostpointercapture={onLostPointerCapture}
      >
        <span
          style:--shogi-piece-width={appearance.handScale !== 1
            ? `min(calc(var(--shogi-hand-base-width) * ${appearance.handScale}), calc(var(--shogi-hand-base-width) + ${appearance.handExtraWidth}px))`
            : null}
          class={draggingKind === kind
            ? "invisible"
            : available || selected
              ? shogiPieceLiftClasses(selected)
              : ""}
        >
          <ShogiPiece {kind} {direction} />
        </span>
        {#if count >= 2}
          <span
            aria-hidden="true"
            class="absolute top-[-1px] right-[-1px] grid min-w-[15px] h-[15px] place-items-center rounded-full bg-[#785315] px-[2px] text-[10px] leading-none font-bold text-white tabular-nums"
          >
            {count}
          </span>
        {/if}
      </button>
    {/if}{/each}
</div>
