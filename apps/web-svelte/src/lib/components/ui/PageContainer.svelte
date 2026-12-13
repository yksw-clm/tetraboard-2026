<script lang="ts">
  import type { Snippet } from "svelte";

  // 画面の端から端まで使い、左右は内側の余白（PC 20px、スマホ 16px）だけにする。
  // 読み物のページなど、行の長さを抑えたいときは maxWidth を渡す。
  let {
    maxWidth,
    children,
  }: {
    /** 中身の最大の幅（CSS の値） */
    maxWidth?: string;
    children: Snippet;
  } = $props();
</script>

<div class="container" style:max-width={maxWidth}>
  {@render children()}
</div>

<style>
  .container {
    box-sizing: content-box;
    margin-inline: auto;
    padding-inline: var(--tb-gutter);
  }
</style>
