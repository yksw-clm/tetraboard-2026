<script lang="ts">
  import MatchReplayPage from "#lib/components/room/MatchReplayPage.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>TetraBoard</title>
  <meta name="robots" content="noindex,follow" />
</svelte:head>
<MatchReplayPage matchId={data.matchId} position={data.position} publicView={false} />
