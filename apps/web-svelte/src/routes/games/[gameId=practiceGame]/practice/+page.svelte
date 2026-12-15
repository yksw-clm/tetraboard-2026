<script module lang="ts">
  let openedInDocument = false;
</script>

<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { practicePath } from "@tetraboard/protocol/games";
  import { useFullscreen } from "#lib/pageShell.ts";
  import {
    readLobbyPracticeEntry,
    type LobbyPracticeEntry,
  } from "#lib/practice/practicePreferences.ts";
  import { loadPracticeView } from "#lib/components/practice/practiceViews.ts";
  import PracticeLoading from "#lib/components/practice/PracticeLoading.svelte";
  import type { PracticeGame } from "../../../../params/practiceGame.ts";
  import type { PageProps } from "./$types";

  let { params }: PageProps = $props();
  useFullscreen();
  let initial = $state.raw<{
    game: PracticeGame;
    resume: boolean;
    options: LobbyPracticeEntry | null;
  }>();
  afterNavigate(({ type }) => {
    const game = params.gameId;
    if (initial?.game === game) return;
    const entry = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    const resume =
      !openedInDocument &&
      type === "enter" &&
      entry?.type === "reload" &&
      new URL(entry.name).pathname.replace(/\/$/, "") === practicePath(game);
    initial = {
      game,
      resume,
      options: type === "goto" ? readLobbyPracticeEntry(game, page.state) : null,
    };
    openedInDocument = true;
  });
</script>

<svelte:head>
  <title>TetraBoard</title>
  <meta property="og:site_name" content="TetraBoard" />
  <meta name="robots" content="noindex,follow" />
</svelte:head>
{#if initial && initial.game === params.gameId}
  {#key initial.game}
    {#await loadPracticeView(initial.game)}
      <PracticeLoading game={params.gameId} />
    {:then view}
      <view.default resume={initial.resume} options={initial.options} />
    {/await}
  {/key}
{:else}
  <PracticeLoading game={params.gameId} />
{/if}
