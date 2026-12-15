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
