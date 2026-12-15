<script lang="ts">
  import type { Snippet } from "svelte";
  let {
    class: className,
    children,
    compact = false,
    wrapContent = true,
    title,
    description,
    footer,
  }: {
    class?: string;
    children: Snippet;
    compact?: boolean;
    wrapContent?: boolean;
    title?: string;
    description?: string;
    footer?: Snippet;
  } = $props();
</script>

<div
  class={[
    "card card--default rounded-panel border border-solid border-line bg-white text-ink shadow-panel",
    compact ? "py-[10px] px-[14px] gap-2 [@media(max-width:767px)]:px-3" : "p-5",
    className,
  ]}
>
  {#if title}<div class="card__header">
      <h3 class="card__title">{title}</h3>
      {#if description}<p class="card__description">{description}</p>{/if}
    </div>{/if}
  {#if wrapContent}
    <div class="card__content">{@render children()}</div>
  {:else}
    {@render children()}
  {/if}
  {#if footer}<div class="card__footer">{@render footer()}</div>{/if}
</div>
