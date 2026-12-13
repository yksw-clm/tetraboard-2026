<script lang="ts">
  // 順位の札（1位は金の地）。
  let { rank }: { rank: number } = $props();
</script>

<span class={["tb-number", "rank", { first: rank === 1 }]}>{rank}位</span>

<style>
  .rank {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 48px;
    height: 32px;
    box-sizing: border-box;
    padding: 0 8px;
    border-radius: 10px;
    background: var(--tb-color-bg);
    font-size: 15px;
  }
  .first {
    background: var(--tb-color-award-bg);
    color: var(--tb-color-award-ink);
  }
</style>
