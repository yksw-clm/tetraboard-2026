<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "../ui/Icon.svelte";
  const ratings = [1500, 1512, 1528, 1547, 1565, 1582, 1600];
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = $state(media.matches);
  onMount(() => {
    const sync = () => (reduced = media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });
  let step = $state(0);
  $effect(() => {
    if (reduced || step === ratings.length - 1) return;
    const timer = window.setTimeout(() => step++, 1000);
    return () => window.clearTimeout(timer);
  });
  const rating = $derived(ratings[reduced ? ratings.length - 1 : step]!);
  const animate = $derived(!reduced && step > 0);
</script>

<div class="flex flex-col items-center gap-1">
  <div
    role="img"
    aria-label="レートのイメージ：1500から1600へ上がる演出"
    class="flex items-center gap-4 py-1"
  >
    <span class="grid size-16 place-items-center rounded-full bg-brand/10 text-brand">
      <Icon name="trophy" class="size-9" />
    </span>
    <span aria-hidden="true" class="relative mr-10 inline-flex">
      {#key rating}
        <span
          class={[
            "inline-block w-[4ch] text-left text-[40px] font-bold leading-none tabular-nums text-brand",
            animate && "motion-safe:[animation:rating-preview-bounce_360ms_ease-out]",
          ]}
        >
          {rating}
        </span>
        {#if animate}<span
            class="absolute left-full top-1 ml-2 text-sm font-bold tabular-nums text-emerald-700 motion-safe:[animation:rating-preview-gain_900ms_ease-out_both]"
          >
            +{rating - ratings[step - 1]!}
          </span>{/if}
      {/key}
    </span>
  </div>
  <p class="text-xs text-muted">レートのイメージ</p>
</div>
