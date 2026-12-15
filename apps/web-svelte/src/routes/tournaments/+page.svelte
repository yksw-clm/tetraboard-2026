<script lang="ts">
  import { onMount } from "svelte";
  import PublicTournament from "#lib/components/tournaments/PublicTournament.svelte";
  import TournamentList from "#lib/components/tournaments/TournamentList.svelte";
  import PageContainer from "#lib/components/ui/PageContainer.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
</script>

<PublicTournament {...data} starting={!mounted} />
{#if mounted}
  <main class="app-theme lobby-background min-h-dvh text-ink">
    <PageContainer>
      <div class="py-6"><TournamentList game="all" headingLevel="h1" /></div>
    </PageContainer>
  </main>
{/if}
