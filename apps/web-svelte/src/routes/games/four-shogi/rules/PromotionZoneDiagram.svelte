<script lang="ts">
  import DiagramBoard from "./DiagramBoard.svelte";
</script>

<div
  role="img"
  aria-label="南から見た成れる区域。盤の向こう側の3段すべてが成れる区域です。"
  class="mx-auto w-full max-w-[288px] text-center text-sm font-bold"
>
  <DiagramBoard size={9}>
    {#snippet overlay()}
      <div class="absolute inset-x-0 top-0 h-1/3 bg-[#ffeb8980]"></div>
      <div class="absolute inset-x-0 top-0 z-[3] grid h-1/3 place-items-center">
        <span class="rounded bg-[#fff7dd] px-3 py-1">成れる区域</span>
      </div>
    {/snippet}
  </DiagramBoard>
  <span class="block pt-1">南（自分）</span>
</div>
