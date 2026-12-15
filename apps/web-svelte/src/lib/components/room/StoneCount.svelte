<script lang="ts">
  import type { Color } from "@tetraboard/four-reversi";
  import { colorNames } from "#lib/board/stonePresentation.ts";
  import Stone from "#lib/board/reversi/Stone.svelte";
  let {
    color,
    count,
    reversiAppearance,
  }: { color: Color; count: number | null; reversiAppearance?: string } = $props();
</script>

<span
  data-testid="player-stone-count"
  data-reversi-appearance={reversiAppearance}
  class="inline-flex shrink-0 items-center gap-[6px] text-[13px] font-bold tabular-nums [@container(max-width:160px)]:text-[11px] [@container(max-width:160px)]:gap-[3px]"
  aria-label={colorNames[color] + (count === null ? "" : "、" + count + "石")}
>
  <Stone
    {color}
    className="size-[19px] shadow-[inset_0_-1px_2px_#0002] [@container(max-width:160px)]:size-4"
  />
  {count ?? ""}
</span>
