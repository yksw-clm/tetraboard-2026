<script lang="ts">
  import mark from "../assets/brand/tetraboard-mark.svg?no-inline";
  let { premiumId }: { premiumId?: string } = $props();
</script>

<span class="grid size-8 place-items-center">
  <img
    src={mark}
    width="28"
    height="28"
    alt=""
    class="block [@media(max-width:1023px)]:size-[26px]"
  />
</span>
<span class="relative flex h-10 items-center [@media(max-width:1023px)]:h-[30.4px]">
  <span
    class="brand-wordmark relative inline-block aspect-[485/80] shrink-0 h-5 [@media(max-width:1023px)]:h-[15.2px]"
    role="img"
    aria-label="TetraBoard"
  >
    <span aria-hidden="true" class="brand-wordmark-tetra absolute inset-0 bg-ink"></span>
    <span aria-hidden="true" class="brand-wordmark-board absolute inset-0 bg-brand"></span>
  </span>
  {#if premiumId}<span
      id={premiumId}
      class="pointer-events-none absolute top-full left-0 -mt-1 rounded-full bg-amber-100 px-1.5 text-[10px]/[14px] font-semibold tracking-normal text-amber-900"
    >
      Premium
    </span>{/if}
</span>
