<script lang="ts">
  import type { Snippet } from "svelte";

  // 下に固定する帯（スマホ）。大会のページの「今できること」、対局画面の下の帯。
  let { children }: { children: Snippet } = $props();
</script>

<div class="bottom-bar">
  {@render children()}
</div>

<style>
  .bottom-bar {
    position: sticky;
    bottom: 0;
    z-index: 5;
    display: flex;
    gap: var(--tb-space-2);
    padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
    background: var(--tb-color-surface);
    border-top: 1px solid var(--tb-color-line);
  }
</style>
