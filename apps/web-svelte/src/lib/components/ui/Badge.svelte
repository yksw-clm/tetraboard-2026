<script lang="ts">
  let { connected }: { connected: boolean } = $props();
</script>

<span
  class={[
    "badge badge--default badge--bottom-right badge--sm badge--primary absolute right-0 bottom-0 size-[11px] min-w-[11px] min-h-[11px] max-w-[11px] max-h-[11px] aspect-square border-2 border-solid border-white p-0 rounded-full [transform:translate(20%,20%)]",
    connected ? "bg-[#34a871]" : "bg-[#e2b232]",
  ]}
  role="img"
  aria-label={connected ? "接続中" : "切断中"}
></span>
