<script lang="ts">
  import type { BadgeId, BadgeTier, GameId } from "@tetraboard/protocol";
  let {
    game,
    b,
    size = 56,
  }: { game: GameId; b: { id: BadgeId; tier: BadgeTier; value: number }; size?: number } = $props();
  const width = $derived(game === "four-reversi" ? 51 : 52);
</script>

<span
  style:width={size + "px"}
  aria-hidden="true"
  class="relative inline-block shrink-0 align-middle max-w-full aspect-square [container-type:inline-size]"
>
  <img
    src={`/assets/badges/${game}/${b.id}-star-${b.tier || 1}.webp`}
    alt=""
    draggable="false"
    width={size}
    height={size}
    class:grayscale={b.tier === 0}
    class:opacity-35={b.tier === 0}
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
