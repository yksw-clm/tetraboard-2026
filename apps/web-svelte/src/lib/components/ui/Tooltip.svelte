<script lang="ts">
  import type { Snippet } from "svelte";
  import { positionPopup } from "./positionPopup.ts";
  let { label, children }: { label: string; children: Snippet<[string]> } = $props();
  const id = $props.id();
  let anchor: HTMLSpanElement;
  let panel: HTMLSpanElement;
  let timer: ReturnType<typeof setTimeout>;
  function show() {
    clearTimeout(timer);
    panel.showPopover();
    positionPopup(anchor, panel, "top");
  }
  function hide() {
    clearTimeout(timer);
    panel.hidePopover();
  }
  $effect(() => () => clearTimeout(timer));
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === "Escape") hide();
  }}
  onscroll={hide}
/>
<span
  role="group"
  class="inline-flex"
  bind:this={anchor}
  onfocusin={show}
  onfocusout={hide}
  onpointerenter={(event) => {
    if (event.pointerType === "mouse")
      timer = setTimeout(
        show,
        Number.parseFloat(getComputedStyle(anchor).getPropertyValue("--tooltip-delay")) || 0,
      );
  }}
  onpointerleave={hide}
>
  {@render children(id)}
</span>
<span
  {id}
  role="tooltip"
  bind:this={panel}
  popover="manual"
  class="tooltip fixed inset-auto m-0 text-ink"
>
  {label}
</span>
