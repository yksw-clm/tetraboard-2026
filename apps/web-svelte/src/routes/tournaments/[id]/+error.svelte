<script lang="ts">
  import { page } from "$app/state";
  import TournamentScreen from "./TournamentScreen.svelte";
</script>

<TournamentScreen
  id={Number(page.params.id)}
  content={null}
  origin={page.url.origin}
  indexable={false}
/>
