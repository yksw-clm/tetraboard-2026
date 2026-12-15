<script lang="ts">
  import MatchReplayPage from "#lib/components/room/MatchReplayPage.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>{data.metadata.title}</title>
  <meta name="robots" content="noindex,follow" />
  {#each data.metadata.tags as tag}
    {#if tag.kind === "property"}<meta property={tag.key} content={tag.value} />
    {:else}<meta name={tag.key} content={tag.value} />{/if}
  {/each}
</svelte:head>
<MatchReplayPage matchId={data.matchId} position={data.position} publicView />
