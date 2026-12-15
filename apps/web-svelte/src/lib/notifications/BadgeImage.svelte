<script lang="ts">
  import type { EarnedBadge, GameId } from "@tetraboard/protocol";
  let { game, b }: { game: GameId; b: EarnedBadge } = $props();
  const width = $derived(game === "four-reversi" ? 51 : 52);
</script>

<span
  aria-hidden="true"
  class="relative inline-block shrink-0 align-middle w-14 max-w-full aspect-square [container-type:inline-size]"
>
  <img
    src={`/assets/badges/${game}/${b.id}-star-${b.tier || 1}.webp`}
    alt=""
    draggable="false"
    width="56"
    height="56"
    class="block h-auto w-full select-none object-contain"
  />
  {#if b.tier === 3}
    <span
      class="pointer-events-none absolute left-1/2 text-center font-bold leading-none text-white tabular-nums"
      style:top={game === "four-shogi" && b.id === "wins" ? "69%" : "70%"}
      style:width={width + "%"}
      style:transform="translate(-50%,-50%)"
      style:font-size={Math.min(15, width / (String(b.value).length * 0.65)) + "cqw"}
    >
      {b.value}
    </span>
  {/if}
</span>
