<script lang="ts" generics="T extends string">
  // 切り替え（2〜4 個から 1 つを選ぶ。シングルス／ダブルスなど）。選んだものは緑で塗る。
  let {
    label,
    options,
    value = $bindable(),
    onchange,
  }: {
    /** まとまりの読み上げる名前 */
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

<div class="segmented" role="group" aria-label={label}>
  {#each options as option (option.value)}
    <button
      type="button"
      class={["segment", { selected: option.value === value }]}
      aria-pressed={option.value === value}
      onclick={() => select(option.value)}
    >
      {option.label}
    </button>
  {/each}
</div>

<style>
  .segmented {
    display: inline-flex;
    padding: 3px;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-surface);
    box-shadow: inset 0 0 0 1.5px var(--tb-color-line);
  }
  .segment {
    height: 38px;
    padding: 0 16px;
    border: 0;
    border-radius: var(--tb-radius-pill);
    background: transparent;
    color: var(--tb-color-ink-muted);
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 0.2s;
  }
  .selected {
    background: var(--tb-color-primary);
    color: #fff;
  }
</style>
