<script lang="ts">
  import type { Item } from "./focus.ts";
  let {
    label,
    items,
    value = $bindable(),
    name,
    cards = false,
    horizontal = false,
  }: {
    items: readonly (Item & { description?: string })[];
    cards?: boolean;
    horizontal?: boolean;
    value?: string;
    label: string;
    name?: string;
  } = $props();
  const id = $props.id();
</script>

<div
  class={[
    "radio-group radio-group--primary",
    cards && "grid! grid-cols-2 auto-rows-fr gap-[10px]! [@media(max-width:400px)]:grid-cols-1",
    horizontal && "flex-row! gap-4!",
  ]}
  data-orientation={horizontal || cards ? "horizontal" : "vertical"}
  role="radiogroup"
  aria-label={label}
>
  {#each items as item (item.value)}
    <label
      class={["radio", cards && "min-w-0"]}
      data-selected={value === item.value || undefined}
      data-disabled={item.disabled || undefined}
    >
      <span
        class={[
          "radio__content",
          cards &&
            "flex h-full gap-[9px] py-[13px] px-3 border border-solid border-line rounded-[11px] cursor-pointer font-normal w-full",
          cards && (item.description ? "items-start" : "items-center"),
          cards &&
            value === item.value &&
            "border-entry-selection-line! bg-entry-selection-surface",
          horizontal && "flex items-center gap-[6px]",
        ]}
        data-slot="radio-content"
      >
        <input
          type="radio"
          class="sr-only peer"
          name={name ?? id}
          value={item.value}
          bind:group={value}
          disabled={item.disabled}
        />
        <span
          class={[
            cards && item.description && "mt-0.5",
            "radio__control border border-solid [.radio:not([data-selected]):not(:has(:checked,[aria-checked=true]))_&]:border-muted [.radio:not([data-selected]):not(:has(:checked,[aria-checked=true]))_&]:bg-white peer-focus-visible:outline-solid peer-focus-visible:outline-focus",
          ]}
        >
          <span class="radio__indicator"></span>
        </span>
        <span
          class={["label", cards && !item.description && "text-[13px] font-[650]!"]}
          data-slot="label"
        >
          {#if item.description}<strong class="block text-[13px]">{item.label}</strong><small
              class="block mt-[3px] text-muted text-[11px]"
            >
              {item.description}
            </small>{:else}{item.label}{/if}
        </span>
      </span>
    </label>
  {/each}
</div>
