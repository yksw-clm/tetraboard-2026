<script lang="ts" generics="T extends string">
  import type { Snippet } from "svelte";
  import { nextFocus } from "../ui/focus.ts";
  let {
    items,
    label,
    value,
    onchange,
    children,
    hidden = false,
    filter = false,
    between,
  }: {
    items: readonly { value: T; label: string }[];
    value: T;
    label: string;
    onchange: (value: T) => void;
    children: Snippet;
    hidden?: boolean;
    filter?: boolean;
    between?: Snippet;
  } = $props();
  const id = $props.id();
</script>

<div class={["tabs", filter ? "flex flex-col gap-3" : "contents!"]} data-orientation="horizontal">
  <div class={filter ? "" : "contents"}>
    <div
      role="tablist"
      aria-label={label}
      {hidden}
      data-orientation="horizontal"
      class={[
        "tabs__list flex gap-1 rounded-full bg-surface-muted p-1",
        hidden && "hidden!",
        !filter && "w-full min-w-0 self-start [@media(min-width:651px)]:w-[240px]",
      ]}
    >
      {#each items as item, i}
        {@const active = item.value === value}
        <button
          type="button"
          role="tab"
          id="{id}-{item.value}"
          aria-selected={active}
          aria-controls={active ? id : undefined}
          tabindex={active ? 0 : -1}
          data-selected={active || undefined}
          class={[
            "tabs__tab relative isolate flex min-h-[38px] flex-1 items-center justify-center gap-2 rounded-full bg-transparent font-[650] text-muted data-[selected=true]:text-brand focus-visible:outline-[3px] focus-visible:outline-focus",
            filter
              ? "min-w-0 whitespace-nowrap px-0 text-xs sm:px-3 sm:text-[13px]"
              : "px-3 text-[13px]",
          ]}
          onkeydown={(event) => {
            const next = nextFocus(items, i, event.key, true);
            if (next !== undefined) {
              event.preventDefault();
              document.getElementById(id + "-" + items[next]!.value)?.focus();
            }
          }}
          onfocus={() => {
            if (!active) onchange(item.value);
          }}
          onclick={() => {
            if (!active) onchange(item.value);
          }}
        >
          {item.label}
          {#if active}<span
              class="tabs__indicator -z-10 rounded-full bg-white shadow-panel motion-reduce:transition-none"
            ></span>{/if}
        </button>
      {/each}
    </div>
    {#if filter}<p class="mt-2 mb-0 text-xs text-muted">レート戦にはCPU補充局を含みます。</p>{/if}
  </div>
  {@render between?.()}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (タブを表示する場合だけパネルをフォーカス可能にする) -->
  <div
    {id}
    role={hidden ? undefined : "tabpanel"}
    aria-labelledby={hidden ? undefined : id + "-" + value}
    class={["tabs__panel min-h-0 min-w-0", filter && "flex flex-col gap-3 p-0"]}
    tabindex={hidden ? undefined : 0}
  >
    {@render children()}
  </div>
</div>
