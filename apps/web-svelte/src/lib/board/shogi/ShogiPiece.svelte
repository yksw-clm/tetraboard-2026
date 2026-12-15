<script lang="ts">
  import type { HandPieceKind, PieceKind } from "@tetraboard/shogi-ui/types";

  import type { ShogiPieceDirection } from "@tetraboard/shogi-ui/presentation";
  import { shogiImageStore, shogiPieceImage } from "@tetraboard/shogi-ui/images";
  import { useShogiAppearance } from "./context.ts";

  const rotationClasses: Record<ShogiPieceDirection, string> = {
    up: "",
    down: "",
    right: "rotate-90",
    left: "-rotate-90",
  };
  const fallbackRotationClasses: Record<ShogiPieceDirection, string> = {
    ...rotationClasses,
    down: "rotate-180",
  };
  type ShogiPieceProps = {
    kind: PieceKind | HandPieceKind;
    promoted?: boolean;
    deadKing?: boolean;
    direction: ShogiPieceDirection;
    royalKing?: boolean;
  };

  let {
    kind,
    promoted = false,
    deadKing = false,
    direction,
    royalKing = false,
  }: ShogiPieceProps = $props();

  const context = useShogiAppearance();
  const piece = $derived(
    shogiPieceImage(kind, promoted, deadKing, direction, royalKing, context().sprites),
  );
  let failed = $state(false);
  let ready = $state(false);
  $effect.pre(() => {
    const { src } = piece;
    failed = false;
    if (context().onPieceError) return;
    const update = () => {
      ready = shogiImageStore.getStatus(src) === "ready";
    };
    update();
    void shogiImageStore.prepare(src);
    return shogiImageStore.subscribe(src, update);
  });
</script>

{#snippet bitmap(hidden: boolean)}
  <img
    src={piece.src}
    alt=""
    onerror={context().onPieceError ??
      (() => {
        failed = true;
      })}
    draggable={false}
    aria-hidden="true"
    data-testid="shogi-piece"
    data-piece-direction={direction}
    class={`block w-[var(--shogi-piece-width)] max-w-none aspect-[140/148] object-contain select-none pointer-events-none ${rotationClasses[direction]} ${hidden ? "invisible" : ""}`}
  />
{/snippet}
{#key piece.src}
  {#if context().onPieceError}
    {@render bitmap(false)}
  {:else}
    <span
      aria-hidden="true"
      class="relative block w-[var(--shogi-piece-width)] aspect-[140/148] select-none pointer-events-none"
    >
      {@render bitmap(!ready || failed)}
      {#if !ready || failed}
        <span
          class={`absolute inset-0 box-border grid place-items-center rounded-[2px] border border-solid border-[#9c6f14] bg-[#f8e0a1] text-[#543618] font-bold leading-none text-[length:calc(var(--shogi-piece-width)*0.36)] [writing-mode:vertical-rl] ${fallbackRotationClasses[direction]}`}
        >
          {piece.name}
        </span>
      {/if}
    </span>{/if}{/key}
