<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  // 文字の入力（チャット・投稿・名前）。白い地に薄い線、選ぶと緑の枠。
  // pill はチャットの 1 行、box は名前などのフォームの欄。見える名前がないときは aria-label を渡す。
  let {
    shape = "box",
    value = $bindable(""),
    class: className,
    ...rest
  }: Omit<HTMLInputAttributes, "value"> & {
    shape?: "pill" | "box";
    value?: string;
  } = $props();
</script>

<input class={["field", shape, className]} bind:value {...rest} />

<style>
  .field {
    box-sizing: border-box;
    width: 100%;
    border: 0;
    background: var(--tb-color-surface);
    color: var(--tb-color-ink);
    box-shadow: inset 0 0 0 1.5px var(--tb-color-line);
    font-family: inherit;
  }
  .field::placeholder {
    color: var(--tb-color-ink-muted);
    opacity: 0.8;
  }
  .field:focus {
    outline: none;
    box-shadow: inset 0 0 0 2px var(--tb-color-primary);
  }
  .pill {
    height: 44px;
    padding: 0 16px;
    border-radius: var(--tb-radius-pill);
    font-size: 14px;
  }
  /* スマホで入力のたびに拡大されないよう 16px にする */
  .box {
    height: 48px;
    padding: 0 14px;
    border-radius: 14px;
    font-size: 16px;
  }
</style>
