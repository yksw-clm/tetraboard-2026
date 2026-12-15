<script lang="ts">
  import type { Snippet } from "svelte";
  let {
    title,
    description,
    children,
    id,
  }: { title: string; description?: string; children?: Snippet; id?: string } = $props();
</script>

<div class="flex items-center justify-between gap-4 mb-[10px]">
  <div>
    <h2 {id} class="text-xl leading-normal [@media(max-width:650px)]:text-lg">{title}</h2>
    {#if description}<p class="mt-1 text-muted text-[13px] [@media(max-width:650px)]:text-xs">
        {description}
      </p>{/if}
  </div>
  {@render children?.()}
</div>
