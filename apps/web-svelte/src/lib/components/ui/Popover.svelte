<script lang="ts">
  import type { Snippet } from "svelte";
  import { positionPopup } from "./positionPopup.ts";
  let {
    label,
    trigger,
    children,
  }: { label: string; trigger: Snippet<[string]>; children: Snippet } = $props();
  const id = $props.id();
  let anchor: HTMLSpanElement;
  let panel: HTMLDivElement;
  function position() {
    if (panel.matches(":popover-open")) positionPopup(anchor, panel, "top-end");
  }
</script>

<svelte:window onresize={position} onscroll={position} />
<span bind:this={anchor} class="inline-flex">{@render trigger(id)}</span>
<div
  {id}
  bind:this={panel}
  popover="auto"
  ontoggle={position}
  class="app-theme popover fixed inset-auto m-0 z-50 box-border w-[244px] max-w-[calc(100vw-16px)] rounded-panel border border-line bg-white p-1 text-ink shadow-dialog outline-none"
>
  <div role="dialog" aria-label={label} class="popover__dialog p-0 outline-none">
    {@render children()}
  </div>
</div>
