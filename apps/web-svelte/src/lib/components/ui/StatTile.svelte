<script lang="ts">
  // 数字のタイル（成績の対局数・1位・平均順位、紹介ページの数字）。
  let { label, value, unit }: { label: string; value: string | number; unit?: string } = $props();
</script>

<div class="stat">
  <span class="label">{label}</span>
  <span class="tb-number value">
    {value}{#if unit}<span class="unit">{unit}</span>{/if}
  </span>
</div>

<style>
  .stat {
    display: flex;
    flex-direction: column;
    padding: 12px 14px;
    border-radius: var(--tb-radius-tile);
    background: var(--tb-color-surface);
    line-height: 1.3;
  }
  .label {
    font-size: 12px;
    font-weight: 700;
    color: var(--tb-color-ink-muted);
  }
  .value {
    font-size: 24px;
  }
  .unit {
    margin-left: 4px;
    font-family: var(--tb-font-body);
    font-size: 12px;
    font-weight: 400;
    color: var(--tb-color-ink-muted);
  }
</style>
