<script lang="ts">
  import type { BoardAttachment } from "@tetraboard/protocol/board";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { near, type Media } from "./media.ts";
  let { media, attachment }: { media: Media; attachment: BoardAttachment } = $props();
  let nearby = $state(false);
  const selected = $derived(
    nearby
      ? media
          .attachment(attachment.matchId)
          .then((data) => data.frameAt(attachment.position))
          .catch(() => null)
      : undefined,
  );
</script>

{#snippet loading()}
  <div role="status" aria-label="棋譜を読み込んでいます" class="grid gap-2">
    <div class="aspect-square rounded-control bg-surface-muted"></div>
    <div class="h-5"></div>
  </div>
{/snippet}
<div
  use:near={() => (nearby = true)}
  class="w-full max-w-full [@media(min-width:768px)]:w-96 grid gap-2"
>
  {#if selected}
    {#await selected}
      {@render loading()}
    {:then pos}
      {#if pos}
        {@const label = gameCatalog[pos.game].name + "の盤面"}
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
              <board.default
                {label}
                game={pos.frame.game}
                canPlay={false}
                onPlaceStone={() => {}}
              />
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
        <a
          href="/matches/{attachment.matchId}?position={attachment.position}"
          class="relative z-10 w-fit text-sm text-brand underline underline-offset-2"
        >
          {pos.frame.label}
        </a>
      {:else}<p class="text-sm text-muted">棋譜を表示できません。</p>{/if}
    {/await}
  {:else}{@render loading()}{/if}
</div>
