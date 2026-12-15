<script lang="ts">
  import type { Snippet } from "svelte";
  let { children, class: className }: { children: Snippet; class?: string } = $props();
</script>

<span class={["chip chip--default chip--secondary chip--sm", className]}>
  <span class="chip__label">{@render children()}</span>
</span>
