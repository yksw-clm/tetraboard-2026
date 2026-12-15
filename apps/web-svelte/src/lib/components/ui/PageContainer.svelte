<script lang="ts">
  import type { Snippet } from "svelte";
  let { children }: { children: Snippet } = $props();
</script>

<div class="mx-auto w-full max-w-[1148px] px-6 [@media(max-width:650px)]:px-5">
  {@render children()}
</div>
