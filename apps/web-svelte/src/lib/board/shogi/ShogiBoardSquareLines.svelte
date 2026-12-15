<script lang="ts">
  import { shogiAppearances } from "@tetraboard/shogi-ui/presentation";
  import { useShogiAppearance } from "./context.ts";

  let { x, y, size = 9 }: { x: number; y: number; size?: number } = $props();
  const appearance = useShogiAppearance();
  const color = $derived(shogiAppearances[appearance().id].lines);
</script>

<span
  aria-hidden="true"
  class={`absolute inset-0 z-[1] pointer-events-none border-solid border-t border-l ${x === size - 1 ? "border-r" : "border-r-0"} ${y === size - 1 ? "border-b" : "border-b-0"}`}
  style:border-color={color}
></span>
{#if size === 9 && (x === 3 || x === 6) && (y === 3 || y === 6)}
  <span
    aria-hidden="true"
    class="absolute top-0 left-0 z-[2] size-[clamp(3px,14%,8px)] -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none"
    style:background-color={color}
  ></span>
{/if}
