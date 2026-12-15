<script lang="ts">
  import type { TournamentStanding, TournamentSettings } from "@tetraboard/protocol";
  import PlayerAvatar from "../players/PlayerAvatar.svelte";
  import PlayerProfileTrigger from "../players/PlayerProfileTrigger.svelte";
  let {
    row,
    game,
    large = false,
    avatarOnly = false,
  }: {
    row: TournamentStanding;
    game: TournamentSettings["game"];
    large?: boolean;
    avatarOnly?: boolean;
  } = $props();
  const target = $derived(
    row.profileId ? { source: "profile" as const, profileId: row.profileId } : null,
  );
</script>

{#snippet avatar(size: string)}
  <PlayerAvatar
    appearance={{ kind: "human", avatarUrl: row.avatarUrl }}
    target={row.isGuest ? null : target}
    class={size}
  />
{/snippet}
{#if avatarOnly}
  {@render avatar("size-7")}
{:else}
  <PlayerProfileTrigger
    showRating={false}
    {target}
    {game}
    mode="singles"
    label={row.name}
    class="min-h-11 max-w-full"
  >
    <span class="flex items-center gap-1.5 [@media(max-width:400px)]:gap-1">
      {@render avatar(large ? "size-11" : "size-6 [@media(max-width:400px)]:size-5")}
      <span class="inline-block shrink-0 font-semibold whitespace-nowrap">{row.name}</span>
    </span>
  </PlayerProfileTrigger>
{/if}
