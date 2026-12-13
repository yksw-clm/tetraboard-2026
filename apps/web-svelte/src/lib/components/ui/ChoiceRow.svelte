<script lang="ts" generics="T extends string | number">
  // 選択肢の列（ルームの持ち時間・秒読み、CPU のレベル）。同じ幅で横に並べ、選んだものは薄い緑と緑の枠。
  let {
    label,
    options,
    value = $bindable(),
    onchange,
  }: {
    label: string;
    options: readonly { value: T; label: string }[];
    value: T;
    onchange?: (value: T) => void;
  } = $props();

  function select(next: T) {
    if (next === value) return;
    value = next;
    onchange?.(next);
  }
</script>

<div class="choices" role="group" aria-label={label}>
  {#each options as option (option.value)}
    <button
      type="button"
      class={["tb-press", "choice", { selected: option.value === value }]}
      aria-pressed={option.value === value}
      onclick={() => select(option.value)}
    >
      {option.label}
    </button>
  {/each}
</div>

<style>
  .choices {
    display: flex;
    gap: 6px;
    width: 100%;
  }
  .choice {
    flex: 1;
    min-width: 0;
    height: 40px;
    border: 0;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-surface);
    color: var(--tb-color-ink);
    box-shadow: inset 0 0 0 1.5px var(--tb-color-line-strong);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }
  .selected {
    background: var(--tb-color-selected-bg);
    color: var(--tb-color-selected-ink);
    box-shadow: inset 0 0 0 1.5px var(--tb-color-primary);
  }
</style>
