<script lang="ts">
  import type { Snippet } from "svelte";
  import { type Item, openingFocus, nextFocus, matchingFocus } from "./focus.ts";
  import { positionPopup } from "./positionPopup.ts";
  import Icon from "./Icon.svelte";
  let {
    items,
    label,
    select = false,
    value,
    disabled = false,
    onaction,
    triggerContent,
    triggerClass,
    popoverClass,
    placement,
    keyboardHighlightOnly = false,
    option,
  }: {
    items: readonly Item[];
    label: string;
    select?: boolean;
    value?: string;
    disabled?: boolean;
    onaction: (value: string) => void;
    triggerContent?: Snippet;
    triggerClass?: string;
    popoverClass?: string;
    placement?: Parameters<typeof positionPopup>[2];
    keyboardHighlightOnly?: boolean;
    option?: Snippet<[Item]>;
  } = $props();
  const id = $props.id();
  const selected = $derived(select ? items.find((item) => item.value === value) : undefined);
  let trigger: HTMLButtonElement;
  let popup: HTMLDivElement;
  let open = $state(false);
  let active = $state(-1);
  let keyboard = $state(false);

  function position() {
    if (open) positionPopup(trigger, popup, placement ?? (select ? "bottom-start" : "bottom-end"));
  }
  function focus(index: number, fromKeyboard = true) {
    keyboard = fromKeyboard;
    active = index;
    const element = document.getElementById(id + "-" + index);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest" });
  }
  function show(key: string, fromKeyboard = true) {
    const index = openingFocus(items, key, select ? value : undefined);
    if (index === undefined) return;
    prefix = "";
    popup.showPopover();
    open = true;
    position();
    focus(index, fromKeyboard);
  }
  function close() {
    popup.hidePopover();
    open = false;
    trigger.focus({ preventScroll: true });
  }
  function triggerKey(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      show(event.key);
    }
  }
  function choose(item: Item) {
    if (item.disabled) return;
    if (!item.keepOpen) close();
    onaction(item.value);
  }
  let prefix = "";
  let previousKeyTime = 0;
  function move(event: KeyboardEvent) {
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
      }
      close();
      return;
    }
    if (
      event.key.length === 1 &&
      event.key !== " " &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !event.isComposing
    ) {
      prefix = (event.timeStamp - previousKeyTime < 500 ? prefix : "") + event.key;
      previousKeyTime = event.timeStamp;
      const match = matchingFocus(items, active, prefix);
      if (match !== undefined) focus(match);
      return;
    }
    const index = nextFocus(items, active, event.key);
    if (index !== undefined) {
      event.preventDefault();
      focus(index);
    }
  }
</script>

<svelte:window onresize={position} onscroll={position} />
{#if select}<span id="{id}-label" class="label text-xs font-bold text-muted">{label}</span>{/if}
<button
  bind:this={trigger}
  type="button"
  aria-label={select
    ? selected?.accessibleLabel
      ? label + " " + selected.accessibleLabel
      : undefined
    : label}
  aria-labelledby={select && !selected?.accessibleLabel
    ? id + "-label " + id + "-value"
    : undefined}
  popovertarget="{id}-popup"
  aria-controls={id}
  aria-expanded={open}
  aria-haspopup={select ? "listbox" : "menu"}
  data-open={open || undefined}
  {disabled}
  class={select
    ? (triggerClass ??
      "select__trigger w-full min-w-0 min-h-11 items-center bg-surface-muted text-sm")
    : (triggerClass ??
      "dropdown__trigger relative z-10 ml-auto grid size-11 min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-control border-0 bg-transparent p-0 text-muted hover:bg-surface-muted active:bg-surface-muted focus-visible:outline-3 focus-visible:outline-focus focus-visible:outline-offset-2")}
  onkeydown={triggerKey}
  onclick={(event) => {
    event.preventDefault();
    if (open) close();
    else show("Enter", event.detail === 0);
  }}
>
  {#if select}
    <span class="select__value" id="{id}-value">
      {selected?.label}
    </span>
    <svg
      aria-hidden="true"
      class="select__indicator"
      data-slot="select-default-indicator"
      data-open={open || undefined}
      viewBox="0 0 16 16"
    >
      <path
        fill="currentColor"
        d="M2.97 5.47a.75.75 0 0 1 1.06 0L8 9.44l3.97-3.97a.75.75 0 1 1 1.06 1.06l-4.5 4.5a.75.75 0 0 1-1.06 0l-4.5-4.5a.75.75 0 0 1 0-1.06"
      />
    </svg>
  {:else if triggerContent}{@render triggerContent()}
  {:else}
    <Icon name="ellipsis" />
  {/if}
</button>
<div
  bind:this={popup}
  id="{id}-popup"
  popover="auto"
  ontoggle={() => (open = popup.matches(":popover-open"))}
  class={[
    "app-theme fixed inset-auto m-0 bg-white text-ink",
    select
      ? "select__popover text-sm"
      : "dropdown__popover w-48 rounded-panel border border-solid border-line p-1.5 shadow-dialog",
    popoverClass,
  ]}
>
  <div
    {id}
    role={select ? "listbox" : "menu"}
    aria-label={label}
    data-slot={select ? "list-box" : "dropdown-menu"}
    class={select ? "list-box list-box--default" : "dropdown__menu"}
  >
    {#each items as item, i (item.value)}
      <button
        type="button"
        tabindex="-1"
        id="{id}-{i}"
        role={select ? "option" : "menuitem"}
        aria-label={item.accessibleLabel}
        aria-selected={select ? value === item.value : undefined}
        data-selected={(select && value === item.value) || undefined}
        data-slot={select ? "list-box-item" : "menu-item"}
        disabled={item.disabled}
        data-disabled={item.disabled || undefined}
        data-focused={(active === i && (!keyboardHighlightOnly || keyboard)) || undefined}
        class={[
          "bg-transparent text-left text-ink min-h-11",
          select
            ? "list-box-item list-box-item--default data-[focused=true]:bg-default"
            : "menu-item menu-item--default flex cursor-pointer items-center gap-3 rounded-control px-3 text-sm data-[focused=true]:bg-surface-hover",
        ]}
        onpointermove={() => {
          if (!item.disabled && active !== i) focus(i, false);
          else keyboard = false;
        }}
        onkeydown={move}
        onclick={() => choose(item)}
      >
        {#if option}{@render option(item)}{:else}{item.label}{/if}
        {#if select}<span
            data-slot="list-box-item-indicator"
            class="list-box-item__indicator"
            aria-hidden="true"
          >
            {#if value === item.value}<svg
                data-slot="list-box-item-indicator--checkmark"
                viewBox="0 0 12 12"
              >
                <path d="M1 6l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>{/if}
          </span>{/if}
      </button>
    {/each}
  </div>
</div>
