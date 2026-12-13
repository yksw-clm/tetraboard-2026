<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  // 濃い緑の帯（フェルト）。最初の画面・続きから・大会のカード・友達を呼ぶ。1 画面に 1〜2 か所まで。
  let {
    as = "div",
    padding = "var(--tb-space-5)",
    children,
    class: className,
    ...rest
  }: Omit<HTMLAttributes<HTMLElement>, "children"> & {
    as?: "div" | "section" | "article" | "aside";
    padding?: string;
    children: Snippet;
  } = $props();
</script>

<svelte:element this={as} class={["felt", className]} style:padding {...rest}>
  {@render children()}
</svelte:element>

<style>
  .felt {
    box-sizing: border-box;
    border-radius: var(--tb-radius-card);
    background-color: var(--tb-color-felt);
    background-image:
      radial-gradient(ellipse at 80% 0%, rgb(108 192 42 / 32%), transparent 55%),
      radial-gradient(rgb(181 235 124 / 22%) 1.4px, transparent 1.4px);
    background-size:
      auto,
      20px 20px;
    color: #fff;
  }
</style>
