<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  // パネル（白い枠）。ほとんどの欄の入れ物。角 24px・1.5px の薄い線・小さな影。
  let {
    as = "div",
    padding = "var(--tb-space-5)",
    children,
    class: className,
    ...rest
  }: Omit<HTMLAttributes<HTMLElement>, "children"> & {
    as?: "div" | "section" | "article" | "aside";
    /** 内側の余白（CSS の値） */
    padding?: string;
    children: Snippet;
  } = $props();
</script>

<svelte:element this={as} class={["panel", className]} style:padding {...rest}>
  {@render children()}
</svelte:element>

<style>
  .panel {
    box-sizing: border-box;
    border-radius: var(--tb-radius-card);
    background: var(--tb-color-surface);
    box-shadow: var(--tb-shadow-card);
  }
</style>
