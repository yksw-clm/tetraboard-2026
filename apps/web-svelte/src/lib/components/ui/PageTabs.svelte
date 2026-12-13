<script lang="ts" generics="T extends string">
  // ページの中のタブ（スマホのゲームページ）。画面の端から浮かせた丸い形で、サイトのメニューと見分ける。
  // 中身を切り替えるタブなので、tablist と tab の役割を付ける。中身の側に id と aria-labelledby を付けるのは使う側で行う。
  let {
    label,
    tabs,
    value = $bindable(),
    idPrefix,
    onchange,
  }: {
    label: string;
    tabs: readonly { value: T; label: string }[];
    value: T;
    /** タブと中身を結ぶ id の頭（`${idPrefix}-tab-${value}`、`${idPrefix}-panel-${value}`） */
    idPrefix: string;
    onchange?: (value: T) => void;
  } = $props();

  function select(next: T) {
    if (next === value) return;
    value = next;
    onchange?.(next);
  }

  function onkeydown(event: KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const index = tabs.findIndex((tab) => tab.value === value);
    const next = tabs[(index + step + tabs.length) % tabs.length];
    if (!next) return;
    event.preventDefault();
    select(next.value);
    document.getElementById(`${idPrefix}-tab-${next.value}`)?.focus();
  }
</script>

<div
  class="tabs"
  role="tablist"
  aria-label={label}
  style:grid-template-columns="repeat({tabs.length}, minmax(0, 1fr))"
>
  {#each tabs as tab (tab.value)}
    <button
      type="button"
      role="tab"
      id="{idPrefix}-tab-{tab.value}"
      class={["tab", { selected: tab.value === value }]}
      aria-selected={tab.value === value}
      aria-controls="{idPrefix}-panel-{tab.value}"
      tabindex={tab.value === value ? 0 : -1}
      onclick={() => select(tab.value)}
      {onkeydown}
    >
      {tab.label}
    </button>
  {/each}
</div>

<style>
  .tabs {
    display: grid;
    gap: 2px;
    height: 56px;
    box-sizing: border-box;
    padding: 4px;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-surface);
    box-shadow: var(--tb-shadow-floating);
  }
  .tab {
    border: 0;
    border-radius: var(--tb-radius-pill);
    background: transparent;
    color: var(--tb-color-ink-muted);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .selected {
    background: var(--tb-color-selected-bg);
    color: var(--tb-color-selected-ink);
  }
</style>
