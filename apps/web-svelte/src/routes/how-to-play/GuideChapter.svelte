<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Figure } from "./helpScreenshots.ts";
  import GuideFigure from "./GuideFigure.svelte";

  let { number, id, title, children, figures, desktop }: {
    number: number;
    id: string;
    title: string;
    children: Snippet;
    figures: Snippet;
    desktop?: Figure;
  } = $props();
</script>

<section id={id} aria-labelledby={`${id}-title`} class="scroll-mt-6">
  <div class="card card--default rounded-panel border border-solid border-line bg-white text-ink shadow-panel gap-6 p-5 sm:p-7">
    <div class="grid min-w-0 items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(280px,360px)] md:gap-8">
      <div class="min-w-0">
        <div class="mb-5 flex items-start gap-3">
          <span
            aria-hidden="true"
            class="grid size-9 shrink-0 place-items-center rounded-full bg-surface-hover text-sm font-bold text-brand"
          >
            {number}
          </span>
          <h2 id={`${id}-title`} class="pt-1 text-xl font-bold leading-snug">
            {title}
          </h2>
        </div>
        <div class="space-y-4 text-sm leading-7 text-ink-secondary">{@render children()}</div>
      </div>
      <div class="flex min-w-0 flex-col items-center gap-5">{@render figures()}</div>
    </div>
    {#if desktop}
      <details class="min-w-0 border-t border-solid border-line pt-4">
        <summary class="min-h-11 cursor-pointer py-2 text-sm font-bold text-brand">
          PCの画面例
        </summary>
        <div class="mt-3 flex justify-center">
          <GuideFigure {...desktop} desktop />
        </div>
      </details>
    {/if}
  </div>
</section>
