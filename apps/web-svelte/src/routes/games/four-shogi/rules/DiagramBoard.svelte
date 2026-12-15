<script lang="ts">
  import type { Snippet } from "svelte";
  import board from "#lib/assets/shogi/board-wood.webp";

  let { size, priority = "low", class: className, cell, overlay }: {
    size: 5 | 9;
    priority?: "high" | "low";
    class?: string;
    cell?: Snippet<[number, number]>;
    overlay?: Snippet;
  } = $props();
</script>

<div class={["relative aspect-square bg-[#cb8900] shadow-[0_8px_24px_#71531c25]", className]}>
  <img src={board} alt="" fetchpriority={priority} class="absolute inset-0 size-full object-cover" />
  <div class={[
    "absolute inset-[1.3%] isolate grid [--shogi-piece-width:82%]",
    size === 9 ? "grid-cols-9 grid-rows-9" : "grid-cols-5 grid-rows-5",
  ]}>
    {@render overlay?.()}
    {#each Array(size * size) as _, index}
      {@const x = index % size}
      {@const y = Math.floor(index / size)}
      <div class="relative grid min-w-0 min-h-0 place-items-center">
        {@render cell?.(x, y)}
        <span aria-hidden="true" class={[
          "absolute inset-0 z-[1] pointer-events-none border-solid border-t border-l border-[#3b260c]",
          x === size - 1 ? "border-r" : "border-r-0",
          y === size - 1 ? "border-b" : "border-b-0",
        ]}></span>
        {#if size === 9 && (x === 3 || x === 6) && (y === 3 || y === 6)}
          <span aria-hidden="true" class="absolute top-0 left-0 z-[2] size-[clamp(3px,14%,8px)] -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none bg-[#3b260c]"></span>
        {/if}
      </div>
    {/each}
  </div>
</div>
