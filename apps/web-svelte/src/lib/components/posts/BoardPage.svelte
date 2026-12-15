<script lang="ts">
  import type { LobbyGame } from "../../../params/lobbyGame.ts";
  import type { Timeline, Detail } from "./api.ts";
  import { viewerKey } from "./board.svelte.ts";
  import BoardView from "./BoardView.svelte";
  let {
    data,
  }: {
    data: {
      game: LobbyGame | null;
      number: number | null;
      initial: Timeline | Detail | null;
      origin: string;
      indexable: boolean;
    };
  } = $props();
  const viewer = $derived(viewerKey());
</script>

{#key data.initial}
  {#key viewer}
    <BoardView {...data} {viewer} />
  {/key}
{/key}
