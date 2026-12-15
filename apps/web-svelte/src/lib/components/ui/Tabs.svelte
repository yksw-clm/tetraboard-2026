<script lang="ts">
  import type { Snippet } from "svelte";
  import { type Item, nextFocus } from "./focus.ts";
  let {
    items,
    value = $bindable(),
    label,
    children,
    tabLabel,
    class: className,
    listClass,
    panelClass,
    after,
    keepMounted = false,
  }: {
    items: readonly Item[];
    value?: string;
    label: string;
    class?: string;
    listClass?: string;
    panelClass?: (key: string) => string;
    after?: Snippet;
    tabLabel?: Snippet<[Item]>;
    keepMounted?: boolean;
    children: Snippet<[string]>;
  } = $props();
  const id = $props.id();
  const selected = $derived(
    items.find((item) => item.value === value && !item.disabled)?.value ??
      items.find((item) => !item.disabled)?.value,
  );
  function move(event: KeyboardEvent, index: number) {
    const next = nextFocus(items, index, event.key, true);
    if (next === undefined) return;
    event.preventDefault();
    document.getElementById(id + "-tab-" + next)?.focus();
  }
</script>

<div class={["tabs", className]} data-orientation="horizontal">
  <div
    role="tablist"
    aria-label={label}
    data-orientation="horizontal"
    class={["tabs__list flex gap-1 rounded-full bg-surface-muted p-1", listClass]}
  >
    {#each items as item, i (item.value)}
      {@const active = item.value === selected}
      <button
        type="button"
        role="tab"
        id="{id}-tab-{i}"
        aria-controls="{id}-panel-{i}"
        aria-selected={active}
        data-selected={active || undefined}
        disabled={item.disabled}
        tabindex={active ? 0 : -1}
        onfocus={() => (value = item.value)}
        onclick={() => (value = item.value)}
        onkeydown={(event) => move(event, i)}
        class="tabs__tab relative isolate flex min-h-[38px] flex-1 items-center justify-center gap-2 rounded-full bg-transparent px-3 text-[13px] font-[650] text-muted data-[selected=true]:text-brand focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-2"
      >
        {#if tabLabel}{@render tabLabel(item)}{:else}{item.label}{/if}
        {#if active}<span
            class="tabs__indicator -z-10 rounded-full bg-white shadow-panel motion-reduce:transition-none"
          ></span>{/if}
      </button>
    {/each}
  </div>
  {#each items as item, i (item.value)}
    <div
      role="tabpanel"
      id="{id}-panel-{i}"
      aria-labelledby="{id}-tab-{i}"
      class={["tabs__panel min-h-0 min-w-0 data-[inert=true]:hidden", panelClass?.(item.value)]}
      tabindex="0"
      data-inert={item.value !== selected}
      hidden={item.value !== selected}
    >
      {#if keepMounted || item.value === selected}{@render children(item.value)}{/if}
    </div>
  {/each}
  {@render after?.()}
</div>
