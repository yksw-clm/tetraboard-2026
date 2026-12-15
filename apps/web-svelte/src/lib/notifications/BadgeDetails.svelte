<script lang="ts">
  import BadgeImage from "./BadgeImage.svelte";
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

{#if onShown}
  <span class="flex min-w-0 flex-col items-center gap-2">
    <span>{gameCatalog[award.game].name}</span>
    <span class="flex w-full flex-wrap justify-center gap-2">
      {#each ordered as b}
        <span class="flex w-14 shrink-0 flex-col items-center text-center text-xs">
          <BadgeImage game={award.game} {b} />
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
        <BadgeImage game={award.game} {b} /><span>{badgeDefinitions[b.id].name}・星{b.tier}</span
        ><span>
          累計{b.value}{badgeDefinitions[b.id].unit}
        </span>
      </div>
    {/each}
  </div>
{/if}
