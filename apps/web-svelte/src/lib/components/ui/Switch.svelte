<script lang="ts">
  // スイッチ（お知らせのオン・オフなど）。
  let {
    label,
    checked = $bindable(false),
    disabled = false,
    onchange,
  }: {
    /** 読み上げる名前（何のオン・オフか） */
    label: string;
    checked?: boolean;
    disabled?: boolean;
    onchange?: (checked: boolean) => void;
  } = $props();

  function toggle() {
    checked = !checked;
    onchange?.(checked);
  }
</script>

<button
  type="button"
  role="switch"
  class={["switch", { checked }]}
  aria-checked={checked}
  aria-label={label}
  {disabled}
  onclick={toggle}
>
  <span class="knob"></span>
</button>

<style>
  .switch {
    display: flex;
    justify-content: flex-start;
    width: 52px;
    height: 32px;
    flex: none;
    box-sizing: border-box;
    padding: 3px;
    border: 0;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-off);
    cursor: pointer;
    transition: background-color 0.2s;
  }
  .switch:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .checked {
    justify-content: flex-end;
    background: var(--tb-color-primary);
  }
  .knob {
    width: 26px;
    height: 26px;
    border-radius: var(--tb-radius-pill);
    background: #fff;
    box-shadow: 0 1px 3px rgb(0 0 0 / 25%);
  }
</style>
