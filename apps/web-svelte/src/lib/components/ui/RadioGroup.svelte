<script lang="ts">
  import type { Item } from "./focus.ts";
  let {
    label,
    items,
    value = $bindable(),
    name,
  }: { items: readonly Item[]; value?: string; label: string; name?: string } = $props();
  const id = $props.id();
</script>

<div
  class="radio-group radio-group--primary"
  data-orientation="vertical"
  role="radiogroup"
  aria-label={label}
>
  {#each items as item (item.value)}
    <label
      class="radio"
      data-selected={value === item.value || undefined}
      data-disabled={item.disabled || undefined}
    >
      <span class="radio__content" data-slot="radio-content">
        <input
          type="radio"
          class="sr-only peer"
          name={name ?? id}
          value={item.value}
          bind:group={value}
          disabled={item.disabled}
        />
        <span
          class="radio__control border border-solid [.radio:not([data-selected]):not(:has(:checked,[aria-checked=true]))_&]:border-muted [.radio:not([data-selected]):not(:has(:checked,[aria-checked=true]))_&]:bg-white peer-focus-visible:outline-solid peer-focus-visible:outline-focus"
        >
          <span class="radio__indicator"></span>
        </span>
        <span class="label" data-slot="label">{item.label}</span>
      </span>
    </label>
  {/each}
</div>
