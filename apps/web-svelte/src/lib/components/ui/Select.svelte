<script lang="ts">
  import type { Item } from "./focus.ts";
  import Popup from "./Popup.svelte";
  let {
    value = $bindable(),
    items,
    label,
    disabled = false,
    name,
  }: {
    value?: string;
    items: readonly Item[];
    label: string;
    disabled?: boolean;
    name?: string;
  } = $props();
</script>

<div class="select select--primary w-full min-w-0">
  <Popup select {label} {items} {value} {disabled} onaction={(key) => (value = key)} />
  {#if name}<input type="hidden" {name} {value} {disabled} />{/if}
</div>
