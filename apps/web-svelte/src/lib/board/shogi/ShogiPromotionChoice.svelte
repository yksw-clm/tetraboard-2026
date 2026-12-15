<script lang="ts">
  import { getContext } from "svelte";
  import { promotionContainer } from "./context.ts";
  import type { FourShogiAction, PieceKind, Side } from "@tetraboard/shogi-ui/types";

  import ShogiPiece from "./ShogiPiece.svelte";
  import { shogiPieceDirection, shogiSquareName } from "@tetraboard/shogi-ui/presentation";

  import { promotionPlacement } from "./geometry.ts";
  let {
    choices,
    kind,
    viewerSide,
    interactionSide = viewerSide,
    grid,
    pieceScale,
    onChoose,
  }: {
    choices: readonly Extract<FourShogiAction, { type: "movePiece" }>[];
    kind: PieceKind;
    viewerSide: Side;
    interactionSide?: Side;
    grid: HTMLDivElement | undefined;
    pieceScale: number;
    onChoose: (action: Extract<FourShogiAction, { type: "movePiece" }>) => void;
  } = $props();

  let menu: HTMLDivElement;
  let placement = $state<ReturnType<typeof promotionPlacement>>();
  const squareName = $derived(shogiSquareName(choices[0]!.to));
  const ordered = $derived([...choices].sort((a, b) => Number(b.promote) - Number(a.promote)));
  const container = getContext<(() => HTMLElement) | undefined>(promotionContainer);
  function portal(node: HTMLElement) {
    (container?.() ?? document.body).appendChild(node);
    return { destroy: () => node.remove() };
  }
  $effect(() => {
    const board = grid;
    const target = board?.querySelector(`button[data-square="${squareName}"]`);
    if (!board || !target) return;
    const place = () => {
      const result = promotionPlacement(
        board.getBoundingClientRect(),
        target.getBoundingClientRect(),
        pieceScale,
      );
      const origin = container?.().getBoundingClientRect();
      placement = origin
        ? { ...result, left: result.left - origin.left, top: result.top - origin.top }
        : result;
    };
    void viewerSide;
    place();
    const observer = new ResizeObserver(place);
    observer.observe(board);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  });
  const placed = $derived(!!placement);
  $effect(() => {
    if (placed && !container) menu.querySelector("button")?.focus({ preventScroll: true });
  });
</script>

<div use:portal class={container ? "absolute inset-0 z-[120]" : "fixed inset-0 z-[120]"}>
  <button
    type="button"
    tabindex={-1}
    aria-label="成りを確定"
    class="absolute inset-0 size-full border-0 bg-transparent p-0 cursor-pointer"
    onclick={() => onChoose(ordered[0]!)}
  ></button>
  <div
    bind:this={menu}
    role="group"
    aria-label="成りの選択"
    class={container ? "absolute flex gap-1" : "fixed flex gap-1"}
    style:visibility={placement ? null : "hidden"}
    style:left={placement ? `${placement.left}px` : null}
    style:top={placement ? `${placement.top}px` : null}
    style:--shogi-piece-width={placement ? `${placement.pieceWidth}px` : null}
  >
    {#each ordered as action (action.promote)}
      <button
        type="button"
        aria-label={action.promote ? "成る" : "成らない"}
        class={`box-border grid place-items-center border border-solid border-[#9c6f14] p-[3px] shadow-[0_3px_8px_#54361880] cursor-pointer focus-visible:outline-[3px] focus-visible:outline-[#ffe650] focus-visible:outline-offset-1 ${action.promote ? "bg-gradient-to-b from-[#fff0a8] to-[#b87810]" : "bg-gradient-to-b from-[#f8edc9] to-[#655231]"}`}
        onkeydown={(event) => {
          if (container || event.key !== "Tab") return;
          event.preventDefault();
          const buttons = [...menu.querySelectorAll("button")];
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[(current + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
        }}
        onclick={() => onChoose(action)}
      >
        <ShogiPiece
          {kind}
          promoted={action.promote}
          direction={shogiPieceDirection(interactionSide, viewerSide)}
        />
      </button>
    {/each}
  </div>
</div>
