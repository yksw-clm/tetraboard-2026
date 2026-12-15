<script lang="ts">
  import type { Color } from "@tetraboard/four-reversi";
  let { color, className, square }: { color: Color; className?: string; square?: string } =
    $props();
</script>

<span
  aria-hidden="true"
  data-board-piece={square}
  class={[
    "stone block rounded-full border border-solid border-[#0003]",
    `stone-${color}`,
    className,
  ]}
></span>

<style>
  :global(.stone-black) {
    background: var(--stone-black);
  }
  :global(.stone-white) {
    background: var(--stone-white);
  }
  :global(.stone-red) {
    background: var(--stone-red);
  }
  :global(.stone-blue) {
    background: var(--stone-blue);
  }

  :global(.stone) {
    --stone-black: radial-gradient(circle at 35% 25%, #53635c, #18241f 66%, #0d1812);
    --stone-white: radial-gradient(circle at 35% 25%, #fff, #f4f7f5 60%, #d6ded9);
    --stone-red: radial-gradient(circle at 35% 25%, #ff9197, #ed5661 65%, #c73748);
    --stone-blue: radial-gradient(circle at 35% 25%, #93c2ff, #438fe2 65%, #2b68b7);
    box-shadow:
      inset 0 -3px 5px #0003,
      0 2px 3px #0003;
  }
</style>
