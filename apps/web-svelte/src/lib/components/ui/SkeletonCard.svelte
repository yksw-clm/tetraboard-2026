<script lang="ts">
  import Skeleton from "./Skeleton.svelte";
  let { class: className }: { class: string } = $props();
</script>

<div
  aria-hidden="true"
  class={[
    "card card--default rounded-panel border border-solid border-line bg-white text-ink min-w-0 justify-between p-4 shadow-none",
    className,
  ]}
>
  <div class="flex flex-col gap-3">
    <Skeleton class="h-4 w-1/2" />
    <Skeleton class="h-3 w-2/3" />
  </div>
  <div class="flex items-center justify-between gap-3">
    <Skeleton class="h-5 w-1/3" />
    <Skeleton class="h-5 w-1/4" />
  </div>
</div>
