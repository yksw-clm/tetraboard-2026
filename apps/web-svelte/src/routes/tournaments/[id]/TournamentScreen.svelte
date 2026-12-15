<script lang="ts">
  import { onMount } from "svelte";
  import PublicTournament from "#lib/components/tournaments/PublicTournament.svelte";
  import type { TournamentContent } from "#lib/server/tournamentPages.ts";
  import type { TournamentPageInfo } from "@tetraboard/protocol/tournament-pages";
  let {
    id,
    content,
    origin,
    indexable,
  }: {
    id: number;
    content: TournamentContent;
    origin: string;
    indexable: boolean;
  } = $props();
  let failed = $state(false);
  let live = $state<TournamentPageInfo>();
  let Detail =
    $state<typeof import("#lib/components/tournaments/TournamentDetail.svelte").default>();
  onMount(async () => {
    try {
      Detail = (await import("#lib/components/tournaments/TournamentDetail.svelte")).default;
    } catch {
      failed = true;
    }
  });
</script>

{#key id}
  <PublicTournament
    {origin}
    {indexable}
    {content}
    {failed}
    starting={!Detail}
    live={live?.id === id ? live : undefined}
  />
  {#if Detail}
    <Detail
      {id}
      onUpdate={(value) => (live = value)}
      initialGame={content?.detail?.game}
    />
  {/if}
{/key}
