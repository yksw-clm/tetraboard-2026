<script lang="ts">
  import TournamentScreen from "./TournamentScreen.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

<TournamentScreen {...data} />
