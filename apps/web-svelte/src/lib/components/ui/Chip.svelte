<script lang="ts">
  import type { Snippet } from "svelte";
  let {
    children,
    class: className,
    wrapLabel = true,
  }: { children: Snippet; class?: string; wrapLabel?: boolean } = $props();
</script>

<span data-slot="chip" class={["chip chip--default chip--sm chip--secondary", className]}>
  {#if wrapLabel}
    <span class="chip__label" data-slot="chip-label">{@render children()}</span>
  {:else}
    {@render children()}
  {/if}
</span>
