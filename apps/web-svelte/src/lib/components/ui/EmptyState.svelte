<script lang="ts">
  import type { Snippet } from "svelte";

  // まだないとき（空の掲示板・空のルーム一覧）。行き止まりにせず、次の操作を 1 つ置く。
  let {
    title,
    description,
    action,
  }: { title: string; description?: string; action?: Snippet } = $props();
</script>

<div class="empty">
  <strong>{title}</strong>
  {#if description}<span class="description">{description}</span>{/if}
  {#if action}{@render action()}{/if}
</div>

<style>
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--tb-space-2);
    padding: var(--tb-space-4);
    border-radius: var(--tb-radius-tile);
    background: var(--tb-color-bg);
    text-align: center;
  }
  strong {
    font-size: 15px;
  }
  .description {
    font-size: 13px;
    color: var(--tb-color-ink-muted);
  }
</style>
