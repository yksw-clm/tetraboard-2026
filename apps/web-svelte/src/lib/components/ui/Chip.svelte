<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import Icon from "./Icon.svelte";

  // 絞り込みのチップ（ゲーム一覧・掲示板・大会の結果）。選んだものは薄い緑と緑の枠、先頭に印。
  let {
    pressed = false,
    leading,
    children,
    class: className,
    ...rest
  }: Omit<HTMLButtonAttributes, "children" | "aria-pressed"> & {
    pressed?: boolean;
    /** ゲームの小さいアイコンなど。選んだときは印に替わる */
    leading?: Snippet;
    children: Snippet;
  } = $props();
</script>

<button
  type="button"
  class={["tb-press", "chip", { pressed, "has-leading": !!leading && !pressed }, className]}
  aria-pressed={pressed}
  {...rest}
>
  {#if pressed}
    <Icon name="check" size={14} strokeWidth={3} />
  {:else if leading}
    {@render leading()}
  {/if}
  {@render children()}
</button>

<style>
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 40px;
    flex: none;
    padding: 0 14px;
    border: 0;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-surface);
    color: var(--tb-color-ink);
    box-shadow: inset 0 0 0 1.5px var(--tb-color-line-strong);
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
  }
  .has-leading {
    padding-left: 10px;
  }
  .pressed {
    background: var(--tb-color-selected-bg);
    color: var(--tb-color-selected-ink);
    box-shadow: inset 0 0 0 1.5px var(--tb-color-primary);
  }
</style>
