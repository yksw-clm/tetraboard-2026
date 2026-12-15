<script lang="ts">
  import type { Figure } from "./helpScreenshots.ts";
  let { image: screenshot, alt, caption, eager = false, desktop = false }:
    Figure & { eager?: boolean; desktop?: boolean } = $props();
</script>

<figure class={`m-0 w-full min-w-0 ${desktop ? "max-w-[960px]" : "max-w-[320px]"}`}>
  <div class="overflow-hidden rounded-2xl border border-solid border-line bg-surface-muted p-2 shadow-panel">
    <img
      src={screenshot.src}
      width={screenshot.width}
      height={screenshot.height}
      {alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      class="block h-auto w-full rounded-lg"
    />
  </div>
  <figcaption class="mt-2 text-xs leading-relaxed text-muted">{caption}</figcaption>
</figure>
