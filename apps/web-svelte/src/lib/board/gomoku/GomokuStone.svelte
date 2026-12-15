<svelte:options namespace="svg" />

<script lang="ts">
  import type { GomokuAppearance, GomokuStoneColor } from "./palettes.ts";
  let {
    palette,
    idPrefix,
    color,
    cx,
    cy,
    winning = false,
  }: {
    palette: GomokuAppearance;
    idPrefix: string;
    color: GomokuStoneColor;
    cx: number;
    cy: number;
    winning?: boolean;
  } = $props();
  const stone = $derived(palette.stones[color]);
</script>

<circle
  {cx}
  {cy}
  r="0.43"
  fill={stone.highlight ? `url(#${idPrefix}-${color})` : stone.fill}
  stroke={winning ? palette.winning : stone.edge}
  stroke-width={winning ? 0.095 : palette.stoneStrokeWidth}
/>
