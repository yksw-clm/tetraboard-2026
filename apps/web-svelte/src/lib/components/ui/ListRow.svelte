<script lang="ts">
  import type { Snippet } from "svelte";

  // リストの行（ルーム・大会・結果・設定）。高さ 56〜68px、行の間に薄い線、右に操作。
  let {
    title,
    description,
    leading,
    trailing,
  }: {
    title: string;
    description?: string;
    leading?: Snippet;
    trailing?: Snippet;
  } = $props();
</script>

<div class="row">
  {#if leading}{@render leading()}{/if}
  <span class="text">
    <strong>{title}</strong>
    {#if description}<span class="description">{description}</span>{/if}
  </span>
  {#if trailing}{@render trailing()}{/if}
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: var(--tb-space-3);
    min-height: 60px;
    padding: 4px 0;
  }
  /* 行は同じ入れ物の中に並べる。2 行目から上に線を引く */
  .row:not(:first-child) {
    border-top: 1px solid var(--tb-color-line-soft);
  }
  .text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    line-height: 1.35;
  }
  strong {
    font-size: 14px;
  }
  .description {
    font-size: 12px;
    color: var(--tb-color-ink-muted);
  }
</style>
