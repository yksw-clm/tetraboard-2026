<script lang="ts">
  import { gameCatalog } from "@tetraboard/protocol/games";
  import type { loadAttachmentFrames } from "./frames.ts";
  type Frames = Awaited<ReturnType<typeof loadAttachmentFrames>>;
  let { pos }: { pos: NonNullable<ReturnType<Frames["frameAt"]>> } = $props();
  const label = $derived(gameCatalog[pos.game].name + "の盤面");
</script>

<div
  class={[
    "pointer-events-none aspect-square min-w-0 [--board-size:100%] [&_[data-hand-kind]>.tabular-nums]:origin-top-right [&_[data-hand-kind]>.tabular-nums]:scale-75",
    pos.game.endsWith("shogi") && "[@media(max-width:767px)]:aspect-auto",
  ]}
>
  {#if pos.game === "reversi" || pos.game === "four-reversi"}
    {#await import("../../board/reversi/FourReversiBoard.svelte") then board}
      <board.default
        {label}
        game={pos.frame.game}
        legalMoves={[]}
        canPlay={false}
        onPlaceStone={() => {}}
      />
    {/await}
  {:else if pos.game === "gomoku" || pos.game === "four-gomoku"}
    {#await import("../../board/gomoku/GomokuBoard.svelte") then board}
      <board.default {label} game={pos.frame.game} canPlay={false} onPlaceStone={() => {}} />
    {/await}
  {:else}
    {#await import("../../board/shogi/FourShogiBoardLayout.svelte") then board}
      <board.default
        compact
        standard={pos.game === "shogi"}
        game={pos.frame.game}
        viewerSide="south"
        revision={pos.frame.label}
        eliminatedHands={pos.game === "four-shogi" ? pos.frame.eliminatedHands : undefined}
        checkState={pos.frame.checkState}
        playerCards={{}}
        legalActions={[]}
        canPlay={false}
        onAction={() => {}}
      />
    {/await}
  {/if}
</div>
