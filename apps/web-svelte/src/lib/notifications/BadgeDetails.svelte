<script lang="ts">
  import { onMount } from "svelte";
  import { badgeDefinitions, getBadgeIds, type BadgeNotification } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  let { award, onShown }: { award: BadgeNotification; onShown?: () => void } = $props();
  const ordered = $derived(
    getBadgeIds(award.game).flatMap((id) => award.badges.filter((b) => b.id === id)),
  );
  onMount(() => {
    if (!onShown) return;
    const show = () => {
      if (!document.hidden) onShown?.();
    };
    show();
    document.addEventListener("visibilitychange", show);
    return () => document.removeEventListener("visibilitychange", show);
  });
</script>

{#snippet image(b: BadgeNotification["badges"][number])}
  {@const width = award.game === "four-reversi" ? 51 : 52}
  <span
    aria-hidden="true"
    class="relative inline-block shrink-0 align-middle w-14 max-w-full aspect-square [container-type:inline-size]"
  >
    <img
      src={`/assets/badges/${award.game}/${b.id}-star-${b.tier || 1}.webp`}
      alt=""
      draggable="false"
      width="56"
      height="56"
      class="block h-auto w-full select-none object-contain"
    />
    {#if b.tier === 3}
      <span
        class="pointer-events-none absolute left-1/2 text-center font-bold leading-none text-white tabular-nums"
        style:top={award.game === "four-shogi" && b.id === "wins" ? "69%" : "70%"}
        style:width={width + "%"}
        style:transform="translate(-50%,-50%)"
        style:font-size={Math.min(15, width / (String(b.value).length * 0.65)) + "cqw"}
      >
        {b.value}
      </span>
    {/if}
  </span>
{/snippet}
{#if onShown}
  <span class="flex min-w-0 flex-col items-center gap-2">
    <span>{gameCatalog[award.game].name}</span>
    <span class="flex w-full flex-wrap justify-center gap-2">
      {#each ordered as b}
        <span class="flex w-14 shrink-0 flex-col items-center text-center text-xs">
          {@render image(b)}
          <span>{badgeDefinitions[b.id].name}</span>
          <span>
            星{b.tier}<span class="sr-only">・累計{b.value}{badgeDefinitions[b.id].unit}</span>
          </span>
        </span>
      {/each}
    </span>
  </span>
{:else}
  <div class="flex flex-wrap gap-4">
    {#each ordered as b}
      <div class="flex flex-col items-center gap-1 text-sm">
        {@render image(b)}<span>{badgeDefinitions[b.id].name}・星{b.tier}</span><span>
          累計{b.value}{badgeDefinitions[b.id].unit}
        </span>
      </div>
    {/each}
  </div>
{/if}
